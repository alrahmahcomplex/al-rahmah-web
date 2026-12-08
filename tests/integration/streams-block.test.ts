import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { actAsStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"
import { asOwner, child, holder, named, open, placements, refusal, streamYears, today } from "../support/streams"

// Streams, slice 4b (#449): the school-fee block, stream requests, the reads
// and the Fee schedule's seats once streams are on. Each test opens its
// streams inside its own rolled-back transaction; payments made there run
// record_school_fee_payment as the Accountant.

const yearAndClasses = streamYears()

async function pay(sql: Client, leadId: string, amount: number | null, type = "initial_deposit", paidOn = today) {
  await asOwner(sql)
  await actAsStaff(sql, ACCOUNTANT.id)
  try {
    await sql.query("select public.record_school_fee_payment($1, $2, $3, $4, $5)", [leadId, type, amount, paidOn, randomUUID()])
  } finally {
    await asOwner(sql)
  }
}

async function payRefusal(sql: Client, leadId: string, amount: number | null, type = "initial_deposit", expectedCase: string | null = null): Promise<string> {
  await asOwner(sql)
  await actAsStaff(sql, ACCOUNTANT.id)
  try {
    return await refusal(sql, "select public.record_school_fee_payment($1, $2, $3, $4, $5, $6)", [
      leadId, type, amount, today, randomUUID(), expectedCase,
    ])
  } finally {
    await asOwner(sql)
  }
}

type Outlook = {
  blocked: boolean
  no_empty_seat: boolean
  books_at: number | null
  books_kind: string | null
  placed: { label: string } | null
  would_take: { label: string } | null
  waiting: boolean
  request: { id: string; resolved_at: string | null } | null
}

async function outlook(sql: Client, leadId: string): Promise<Outlook> {
  await asOwner(sql)
  await actAsStaff(sql, MANAGER.id)
  try {
    return (await sql.query<{ o: Outlook }>("select public.lead_seat_outlook($1) as o", [leadId])).rows[0].o
  } finally {
    await asOwner(sql)
  }
}

async function paidTotal(sql: Client, leadId: string): Promise<number> {
  const { rows } = await sql.query<{ total: string }>("select coalesce(sum(amount), 0) as total from public.school_fee_payments where lead_id = $1", [leadId])
  return Number(rows[0].total)
}

describe("the school-fee block", () => {
  test("a child with no seat priority can't pay while no stream takes them, and can once one does", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const placed = await holder(year, c, "Girl", 5)
    const boy = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Girls", 1)
      expect(await outlook(sql, boy)).toMatchObject({ blocked: true, no_empty_seat: true })
      expect(await payRefusal(sql, boy, 300_000)).toBe("needs_new_stream")
      // The preview refuses the same way, before anyone types an amount.
      await actAsStaff(sql, ACCOUNTANT.id)
      expect(await refusal(sql, "select public.preview_school_fee_payment($1, 'initial_deposit', 300000, $2)", [boy, today])).toBe("needs_new_stream")
      await asOwner(sql)
      expect(await paidTotal(sql, boy)).toBe(0)

      await actAsStaff(sql, MANAGER.id)
      await open(sql, year, c, "B", "Boys", 1)
      expect((await outlook(sql, boy)).would_take?.label).toBe("B")
      await pay(sql, boy, 300_000)
      expect(await placements(sql, [placed, boy])).toEqual({ [placed]: "A", [boy]: "B" })
    })
  })

  test("a class with no streams is never full, and a second instalment is never refused", async () => {
    const { year, classes: [noStreams, full] } = await yearAndClasses(2)
    const free = await child(year, noStreams, "Boy")
    const paying = await holder(year, full, "Boy", 5)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, full, "A", "Boys", 1)
      await pay(sql, free, 300_000)
      expect(await paidTotal(sql, free)).toBe(300_000)
      // Already holding a seat: later payments go through.
      await pay(sql, paying, 500_000, "first_instalment")
      expect(await paidTotal(sql, paying)).toBe(800_000)
    })
  })
})

describe("a payment below the deposit (Q33 A: the Seat priority books the seat)", () => {
  test("is kept while a seat is free and books nothing; another child who pays the deposit takes the seat; the next payment below the deposit is refused", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const [first, second] = [await child(year, c, "Girl"), await child(year, c, "Girl")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      expect(await outlook(sql, first)).toMatchObject({ blocked: false, books_at: 300_000, books_kind: "deposit", would_take: { label: "A" } })

      await pay(sql, first, 100_000)
      expect(await placements(sql, [first])).toEqual({ [first]: null })
      await pay(sql, second, 300_000)
      expect(await placements(sql, [first, second])).toEqual({ [first]: null, [second]: "A" })

      // No empty seat now. A payment that still gives no priority never
      // goes over the seats (#590, decision 9); one that reaches the deposit
      // does, once staff saw that case.
      expect(await outlook(sql, first)).toMatchObject({ blocked: false, no_empty_seat: true })
      expect(await payRefusal(sql, first, 100_000)).toBe("needs_new_stream")
      expect(await payRefusal(sql, first, 200_000)).toBe("seat_outcome_changed")
      expect(await paidTotal(sql, first)).toBe(100_000)
      expect(await payRefusal(sql, first, 200_000, "initial_deposit", "over")).toBe("no refusal")
    })
  })
})

describe("stream requests", () => {
  // What two openings leave behind when the waiting girl's row was busy: a
  // mixed stream and a boys' stream with a seat each, her seat in the mixed
  // one counted but not written, and her retry. Returns the boys' stream.
  async function openedWhileHerRowWasBusy(sql: Client, year: number, c: string, girl: string): Promise<string> {
    await asOwner(sql)
    await sql.query("select public.set_audit_actor('system')")
    await sql.query("update public.seat_placements set waiting_xid = '1'::xid8 where lead_id = $1", [girl])
    await sql.query("insert into public.streams (enrollment_year, class_name, label, takes, seats, position) values ($1, $2, 'B', 'Mixed', 1, 2)", [year, c])
    const boys = await sql.query<{ id: string }>(
      "insert into public.streams (enrollment_year, class_name, label, takes, seats, position) values ($1, $2, 'C', 'Boys', 1, 3) returning id",
      [year, c],
    )
    await sql.query("select public.queue_seat_retry($1, $2, $3)", [girl, year, c])
    return boys.rows[0].id
  }

  test("a request answered while its child's row was busy gives him no turn: paying in full, he still comes after the girl already waiting", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const seated = await holder(year, c, "Boy", 20)
    const girl = await holder(year, c, "Girl", 3)
    const boy = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Boys", 1)
      await asOwner(sql)
      await actAsStaff(sql, ADMISSIONS.id)
      const made = (await sql.query("select public.request_stream($1, null, null, null) as r", [boy])).rows[0].r
      // The boys' stream answers his request, but his row was busy too: the
      // request stays open with its own kind of retry.
      const boysStream = await openedWhileHerRowWasBusy(sql, year, c, girl)
      await sql.query("select public.queue_request_retry($1, $2, $3)", [boy, year, c])

      // Full ranks above her Deposit, and she was waiting first.
      const fee = (await sql.query<{ school_fee: number }>("select school_fee from public.lead_seat_priority($1)", [boy])).rows[0].school_fee
      await pay(sql, boy, fee, "full_payment")
      expect(await placements(sql, [seated, girl, boy])).toEqual({ [seated]: "A", [girl]: "B", [boy]: "C" })
      const { rows } = await sql.query("select resolved_at is not null as done, resolved_by_stream_id from public.stream_requests where id = $1", [made.id])
      expect(rows[0]).toEqual({ done: true, resolved_by_stream_id: boysStream })
      expect((await sql.query("select 1 from public.seat_sync_queue where lead_id = any ($1)", [[girl, boy]])).rows).toEqual([])
    })
  })
})
