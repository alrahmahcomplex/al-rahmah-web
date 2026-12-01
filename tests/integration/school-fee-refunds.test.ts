import { randomUUID } from "node:crypto"

import { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { decideDiscount, requestDiscount } from "@/lib/services/discounts"

import { addCurrentStudent } from "../support/current-students"
import { actAsStaff, asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, daysAgo, holder, refusal, streamYears, today } from "../support/streams"

// Who keeps a seat, part 3 (#590, slice C1c): refunds. A refund is recorded
// only for a child on Lost seats, up to what the family paid, and closes the
// application as Declined, No seat available. Total paid is net of refunds.
// Every name is made up. Lost seats are opened by hand here, as the claim
// (C1b) will open them. Most tests pay and refund inside a rolled-back
// transaction, so no class fills up; the races commit, and keep every child
// they pay for in one class a year (`paidClasses`), as seat-calls does.

const yearAndClasses = streamYears()
const paidClasses = new Map<number, string>()
/** A year and its class `d` for the children the races commit. */
async function yearWithPaidClass(): Promise<{ year: number; d: string }> {
  const { year, classes: [spare] } = await yearAndClasses(1)
  const d = paidClasses.get(year) ?? spare
  paidClasses.set(year, d)
  return { year, d }
}

let VIEWER: FixtureStaff
let APPLICANTS_ONLY: FixtureStaff
let HEAD: FixtureStaff
beforeAll(async () => {
  // Reads payments, records none.
  VIEWER = await createThrowawayStaff(["payments.view"])
  // Reads applicants, not payments.
  APPLICANTS_ONLY = await createThrowawayStaff(["leads.view"])
  // Removes current students.
  HEAD = await createThrowawayStaff(["current_students.manage", "leads.view"])
})

async function as(sql: Client, staff: { id: string }) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
}

/** What `staff` is refused with, or "no refusal". Leaves `sql` acting as the owner. */
async function refused(sql: Client, staff: { id: string }, query: string, params: unknown[]): Promise<string> {
  await as(sql, staff)
  try {
    return await refusal(sql, query, params)
  } finally {
    await asOwner(sql)
  }
}

const PAY = "select public.record_school_fee_payment($1, $2, $3, $4, $5) as p"
const REFUND = "select public.record_school_fee_refund($1, $2, $3, $4, $5) as r"
const PREVIEW = "select public.preview_school_fee_refund($1, $2, $3) as r"
const ADJUST = "select public.adjust_school_fee_payment($1, $2, $3, $4, $5, $6, $7, $8) as a"

async function pay(sql: Client, leadId: string, amount: number, paidOn = today, type = "initial_deposit"): Promise<string> {
  await as(sql, ACCOUNTANT)
  try {
    const { rows } = await sql.query<{ p: { payment_id: string } }>(PAY, [leadId, type, amount, paidOn, randomUUID()])
    return rows[0].p.payment_id
  } finally {
    await asOwner(sql)
  }
}

type Refunded = { refund_id: string; total_paid: number; priority: string | null; status: string }

async function refund(
  sql: Client,
  leadId: string,
  amount: number,
  { refundedOn = today, note = null, requestId = randomUUID() }: { refundedOn?: string; note?: string | null; requestId?: string } = {},
): Promise<Refunded> {
  await as(sql, ACCOUNTANT)
  try {
    const { rows } = await sql.query<{ r: Refunded }>(REFUND, [leadId, amount, refundedOn, note, requestId])
    return rows[0].r
  } finally {
    await asOwner(sql)
  }
}

const refundRefusal = (sql: Client, leadId: string, amount: number | null, refundedOn: string | null = today, note: string | null = null) =>
  refused(sql, ACCOUNTANT, REFUND, [leadId, amount, refundedOn, note, randomUUID()])

/** Opens a lost seat for `leadId`, taken by `takenBy`'s payment, as the claim (C1b) will. */
async function lose(sql: Client, leadId: string, takenBy: string, rule = "whole_fee"): Promise<string> {
  await asOwner(sql)
  await sql.query("select public.set_audit_actor('system')")
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
     select l.id, l.enrollment_year, l.class_name, null, 'A', 'Mixed', $2,
            (select p.id from public.school_fee_payments p where p.lead_id = $2 limit 1), $3
     from public.leads l where l.id = $1
     returning id`,
    [leadId, takenBy, rule],
  )
  return rows[0].id
}

/** A refund written straight to the table, as the owner, with the lost seat it needs; the application stays open. */
async function refundRow(sql: Client, leadId: string, lostSeatId: string, amount: number, refundedOn = today): Promise<void> {
  await asOwner(sql)
  await sql.query("select public.set_audit_actor('system')")
  await sql.query(
    "insert into public.school_fee_refunds (lead_id, lost_seat_id, amount, refunded_on, recorded_by, request_id) values ($1, $2, $3, $4, $5, $6)",
    [leadId, lostSeatId, amount, refundedOn, ACCOUNTANT.id, randomUUID()],
  )
}

type Crossings = {
  school_fee: number
  total_paid: number
  payments: number
  full_on: string | null
  first_on: string | null
  first_payment_id: string | null
  deposit_on: string | null
}

async function crossings(sql: Client, leadId: string): Promise<Crossings> {
  await asOwner(sql)
  const { rows } = await sql.query<Crossings>(
    `select school_fee, total_paid::int as total_paid, payments, full_on::text, first_on::text, first_payment_id,
            deposit_on::text
     from public.lead_fee_crossings($1)`,
    [leadId],
  )
  return rows[0]
}

async function seat(sql: Client, leadId: string): Promise<{ priority: string | null; reached_on: string | null; total_paid: number }> {
  await asOwner(sql)
  const { rows } = await sql.query("select priority::text, reached_on::text, total_paid::int from public.lead_seat_priority($1)", [leadId])
  return rows[0]
}

async function leadRow(sql: Client, leadId: string) {
  await asOwner(sql)
  const { rows } = await sql.query<{ status: string; declined_reason: string | null; declined_by: string | null; status_before_decline: string | null }>(
    "select status::text, declined_reason::text, declined_by, status_before_decline::text from public.leads where id = $1",
    [leadId],
  )
  return rows[0]
}

async function lostRow(sql: Client, id: string) {
  const { rows } = await sql.query<{ cleared_cause: string | null }>("select cleared_cause from public.lost_seats where id = $1", [id])
  return rows[0]
}

/** A Passed child of `className` and their lost seat, taken by another child who paid, inside `sql`'s transaction. */
async function lostChild(sql: Client, year: number, className: string, paid: number[] = [300_000]) {
  const [lost, taker] = await Promise.all([child(year, className, "Boy"), child(year, className, "Girl")])
  for (const amount of paid) await pay(sql, lost, amount)
  await pay(sql, taker, 300_000)
  const lostSeatId = await lose(sql, lost, taker)
  return { lost, taker, lostSeatId }
}

describe("recording a refund", () => {
  test("a partial refund lowers Total paid, clears the lost seat as refunded and closes the application", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      // 400,000 stays below every class's First instalment line (DAY CARE's is 440,000).
      const made = await lostChild(sql, year, c, [300_000, 100_000])
      expect(await seat(sql, made.lost)).toMatchObject({ priority: "Deposit", total_paid: 400_000 })

      const done = await refund(sql, made.lost, 250_000, { note: "  Cash at the office.  " })
      expect(done).toMatchObject({ total_paid: 150_000, priority: null, status: "Declined" })

      expect(await seat(sql, made.lost)).toMatchObject({ priority: null, total_paid: 150_000 })
      expect(await lostRow(sql, made.lostSeatId)).toEqual({ cleared_cause: "refunded" })
      expect(await leadRow(sql, made.lost)).toEqual({
        status: "Declined",
        declined_reason: "No seat available",
        declined_by: ACCOUNTANT.id,
        status_before_decline: "Interviewed",
      })
      const { rows } = await sql.query("select lead_id, lost_seat_id, amount, refunded_on::text, note, recorded_by from public.school_fee_refunds where id = $1", [
        done.refund_id,
      ])
      expect(rows[0]).toEqual({ lead_id: made.lost, lost_seat_id: made.lostSeatId, amount: 250_000, refunded_on: today, note: "Cash at the office.", recorded_by: ACCOUNTANT.id })

      // The lead history says the refund cost the Seat priority.
      const history = await sql.query<{ old_values: unknown; new_values: unknown; scope: string }>(
        "select old_values, new_values, scope from public.audit_log where action = 'seat_priority_changed' and row_id = $1",
        [done.refund_id],
      )
      expect(history.rows).toEqual([{ old_values: { priority: "Deposit" }, new_values: { priority: null, cause: "refund" }, scope: "payment" }])
    })
  })

  test("a refund of everything paid leaves Total paid at zero", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost } = await lostChild(sql, year, c)
      expect(await refund(sql, lost, 300_000)).toMatchObject({ total_paid: 0, priority: null, status: "Declined" })
      expect(await crossings(sql, lost)).toMatchObject({ total_paid: 0, payments: 1, deposit_on: null, first_on: null, full_on: null })
    })
  })

  test("an Enrolled child refunded below the line stops being Enrolled because of the refund, then closes", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const [lost, taker] = await Promise.all([child(year, c, "Boy"), child(year, c, "Girl")])
      const fee = (await crossings(sql, lost)).school_fee
      await pay(sql, lost, fee, daysAgo(4), "full_payment")
      expect((await leadRow(sql, lost)).status).toBe("Enrolled")
      await pay(sql, taker, 300_000)
      await lose(sql, lost, taker)

      await refund(sql, lost, 100_000)
      const profile = await sql.query("select recompute_cause, enrolled_trigger from public.lead_fee_profiles where lead_id = $1", [lost])
      expect(profile.rows[0]).toEqual({ recompute_cause: "refund", enrolled_trigger: null })
      expect(await leadRow(sql, lost)).toMatchObject({ status: "Declined", status_before_decline: "Interviewed" })
      expect(await seat(sql, lost)).toMatchObject({ priority: "First instalment", total_paid: fee - 100_000 })
    })
  })

  test("a current student who lost an orange seat and paid a little is refunded and leaves on the refund's path", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const taker = await child(year, c, "Girl")
      const student = await addCurrentStudent(sql, year, c)
      await pay(sql, student, 100_000)
      await pay(sql, taker, 300_000)
      const lostSeatId = await lose(sql, student, taker, "orange")
      expect(await refund(sql, student, 100_000)).toMatchObject({ status: "Declined", total_paid: 0 })
      expect(await leadRow(sql, student)).toMatchObject({ status: "Declined", declined_reason: "No seat available" })
      expect(await lostRow(sql, lostSeatId)).toEqual({ cleared_cause: "refunded" })
      // Any other path still may not decline a current student this way.
      await asOwner(sql)
      const other = await addCurrentStudent(sql, year, c)
      expect(await refusal(sql, "update public.leads set status = 'Declined', declined_reason = 'No seat available' where id = $1", [other])).toBe(
        "current_student_locked",
      )
    })
  })

  test("a retried save hands back the refund; the same request with anything else is request_reused", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost } = await lostChild(sql, year, c)
      const requestId = randomUUID()
      const first = await refund(sql, lost, 100_000, { requestId, note: "Half now." })
      // The child is closed now: a retry is still answered with the refund.
      const again = await refund(sql, lost, 100_000, { requestId, note: "Half now." })
      expect(again).toEqual({ ...first, status: "Declined" })
      const { rows } = await sql.query<{ n: number }>("select count(*)::int as n from public.school_fee_refunds where lead_id = $1", [lost])
      expect(rows[0].n).toBe(1)
      expect(await refused(sql, ACCOUNTANT, REFUND, [lost, 90_000, today, "Half now.", requestId])).toBe("request_reused")
      expect(await refused(sql, ACCOUNTANT, REFUND, [lost, 100_000, today, null, requestId])).toBe("request_reused")
      expect(await refused(sql, ACCOUNTANT, REFUND, [lost, 100_000, daysAgo(1), "Half now.", requestId])).toBe("request_reused")
      // A second refund, with a new request, finds the application closed.
      expect(await refundRefusal(sql, lost, 50_000)).toBe("lead_closed")
    })
  })

  test("refuses wrong amounts and dates, a long note, a child not on Lost seats, and a closed child", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost, taker } = await lostChild(sql, year, c)
      expect(await refundRefusal(sql, lost, 300_001)).toBe("over_total_paid")
      expect(await refundRefusal(sql, lost, 0)).toBe("amount_not_positive")
      expect(await refundRefusal(sql, lost, -5)).toBe("amount_not_positive")
      expect(await refundRefusal(sql, lost, null)).toBe("amount_not_positive")
      expect(await refundRefusal(sql, lost, 1000.5)).toBe("amount_not_whole")
      expect(await refundRefusal(sql, lost, 3_000_000_000)).toBe("amount_too_large")
      expect(await refundRefusal(sql, lost, 1000, null)).toBe("date_missing")
      const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      expect(await refundRefusal(sql, lost, 1000, tomorrow)).toBe("date_in_future")
      expect(await refundRefusal(sql, lost, 1000, today, "x".repeat(1001))).toBe("note_too_long")
      expect(await refundRefusal(sql, randomUUID(), 1000)).toBe("not_found")
      // Paid and placed or waiting, but never lost a seat: no refund.
      expect(await refundRefusal(sql, taker, 1000)).toBe("no_lost_seat")

      // Closed as Inactive: refused, and the lost seat stays as it was.
      await asOwner(sql)
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.leads set closure = 'Inactive', closure_reason = 'Duplicate record' where id = $1", [lost])
      await sql.query("set local session_replication_role = origin")
      expect(await refundRefusal(sql, lost, 1000)).toBe("lead_closed")
    })
  })

  test("only staff who record payments record or preview a refund", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost } = await lostChild(sql, year, c)
      for (const staff of [ADMISSIONS, VIEWER, APPLICANTS_ONLY]) {
        expect(await refused(sql, staff, REFUND, [lost, 1000, today, null, randomUUID()])).toBe("not_permitted")
        expect(await refused(sql, staff, PREVIEW, [lost, 1000, today])).toBe("not_permitted")
      }
      expect(await refused(sql, ACCOUNTANT, REFUND, [lost, 1000, today, null, null])).toBe("request_missing")
    })
  })
})

describe("the review", () => {
  test("shows Total paid and the Seat priority now and after, the lost seat and the closing; it records nothing", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost, lostSeatId } = await lostChild(sql, year, c, [300_000, 100_000])
      await as(sql, ACCOUNTANT)
      const { rows } = await sql.query<{ r: Record<string, unknown> }>(PREVIEW, [lost, 50_000, today])
      await asOwner(sql)
      expect(rows[0].r).toMatchObject({
        amount: 50_000,
        refunded_on: today,
        total_paid: 400_000,
        total_paid_after: 350_000,
        priority: "Deposit",
        priority_after: "Deposit",
        lost_seat: { id: lostSeatId, class_name: c, stream_label: "A", rule: "whole_fee" },
        status_after: "Declined",
        declined_reason_after: "No seat available",
      })
      // No child's name in it.
      expect(JSON.stringify(rows[0].r)).not.toMatch(/student_name|Stream [0-9a-f]{8}/)

      await as(sql, ACCOUNTANT)
      const below = await sql.query<{ r: Record<string, unknown> }>(PREVIEW, [lost, 150_000, today])
      await asOwner(sql)
      expect(below.rows[0].r).toMatchObject({ total_paid_after: 250_000, priority_after: null })

      expect(await refused(sql, ACCOUNTANT, PREVIEW, [lost, 400_001, today])).toBe("over_total_paid")
      const counted = await sql.query<{ n: number }>("select count(*)::int as n from public.school_fee_refunds where lead_id = $1", [lost])
      expect(counted.rows[0].n).toBe(0)
      expect(await leadRow(sql, lost)).toMatchObject({ status: "Interviewed" })
    })
  })
})

describe("Total paid is net of refunds", () => {
  test("a crossing is where the net last reached the line and stayed; one it no longer reaches is cleared", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const [lost, taker] = await Promise.all([child(year, c, "Boy"), child(year, c, "Girl")])
      const fee = (await crossings(sql, lost)).school_fee
      const first = Math.ceil((fee * 40) / 100)
      await pay(sql, lost, 300_000, daysAgo(10))
      const toFirst = await pay(sql, lost, first - 300_000, daysAgo(8))
      await pay(sql, taker, 300_000)
      const lostSeatId = await lose(sql, lost, taker)
      expect(await crossings(sql, lost)).toMatchObject({ total_paid: first, first_on: daysAgo(8), first_payment_id: toFirst, deposit_on: daysAgo(10) })

      // 100,000 back on day -6: below First instalment, still above the deposit.
      await refundRow(sql, lost, lostSeatId, 100_000, daysAgo(6))
      expect(await crossings(sql, lost)).toMatchObject({ total_paid: first - 100_000, payments: 2, first_on: null, first_payment_id: null, deposit_on: daysAgo(10) })
      expect(await seat(sql, lost)).toMatchObject({ priority: "Deposit", reached_on: daysAgo(10) })

      // Paid again on day -4: First instalment again, from that payment.
      const back = await pay(sql, lost, 100_000, daysAgo(4))
      expect(await crossings(sql, lost)).toMatchObject({ total_paid: first, first_on: daysAgo(4), first_payment_id: back, deposit_on: daysAgo(10) })

      // A refund dated before the deposit counts from its own date: the net
      // first reaches the deposit line on day -8, and stays.
      await refundRow(sql, lost, lostSeatId, 10_000, daysAgo(12))
      expect(await crossings(sql, lost)).toMatchObject({ total_paid: first - 10_000, first_on: null, deposit_on: daysAgo(8) })
    })
  })

  test("a Fee waived child stays Full after its money is given back", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const orphan = await child(year, c, "Boy")
    const asked = await requestDiscount(await signedIn(ADMISSIONS), orphan, "qualified_orphan", "Both parents died.", randomUUID())
    if (!asked.ok) throw new Error(`request failed: ${JSON.stringify(asked.error)}`)
    const decided = await decideDiscount(await signedIn(MANAGER), asked.data, { decision: "grant" })
    if (!decided.ok) throw new Error(`grant failed: ${decided.error}`)
    await inRolledBackTransaction(async (sql) => {
      const taker = await child(year, c, "Girl")
      // Paid before the discount was granted, then waived.
      await pay(sql, orphan, 300_000, daysAgo(3))
      await as(sql, ACCOUNTANT)
      await sql.query(PAY, [orphan, "fee_waived", null, daysAgo(2), randomUUID()])
      await pay(sql, taker, 300_000)
      const lostSeatId = await lose(sql, orphan, taker)
      expect(await seat(sql, orphan)).toMatchObject({ priority: "Full", total_paid: 300_000 })
      await refundRow(sql, orphan, lostSeatId, 300_000)
      expect(await seat(sql, orphan)).toMatchObject({ priority: "Full", total_paid: 0 })
    })
  })

  test("the table refuses a refund larger than what is left, and any change", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost, lostSeatId } = await lostChild(sql, year, c)
      await refundRow(sql, lost, lostSeatId, 200_000)
      await sql.query("savepoint over")
      const over = await refundRow(sql, lost, lostSeatId, 100_001).catch((error: Error) => error.message)
      await sql.query("rollback to savepoint over")
      expect(over).toBe("over_total_paid")
      await refundRow(sql, lost, lostSeatId, 100_000)
      expect(await refusal(sql, "update public.school_fee_refunds set note = 'x' where lead_id = $1", [lost])).toBe("payment_locked")
      expect(await refusal(sql, "delete from public.school_fee_refunds where lead_id = $1", [lost])).not.toBe("no refusal")
      // Staff write nothing to it directly.
      expect(
        await refused(sql, ACCOUNTANT, "insert into public.school_fee_refunds (lead_id, lost_seat_id, amount, refunded_on, recorded_by, request_id) values ($1, $2, 1, $3, $4, $5)", [
          lost, lostSeatId, today, ACCOUNTANT.id, randomUUID(),
        ]),
      ).toMatch(/permission denied/)
    })
  })

  test("a payment adjustment may not take the payments below the refunds", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost } = await lostChild(sql, year, c, [300_000, 200_000])
      await refund(sql, lost, 250_000)
      const { rows } = await sql.query<{ id: string; amount: number }>("select id, amount from public.school_fee_payments where lead_id = $1 order by amount desc", [lost])
      const [big] = rows
      // Voiding the 300,000 leaves 200,000 against 250,000 given back.
      expect(await refused(sql, ACCOUNTANT, ADJUST, [big.id, "Duplicate entry", true, null, null, null, null, randomUUID()])).toBe("below_refunds")
      expect(
        await refused(sql, ACCOUNTANT, ADJUST, [big.id, "Wrong amount", false, "initial_deposit", 40_000, today, null, randomUUID()]),
      ).toBe("below_refunds")
      // Down to exactly the refunds is allowed (a closed child takes adjustments).
      expect(
        await refused(sql, ACCOUNTANT, ADJUST, [big.id, "Wrong amount", false, "initial_deposit", 50_000, today, null, randomUUID()]),
      ).toBe("no refusal")
    })
  })
})

describe("reading refunds", () => {
  test("staff who view payments read a child's refunds and who recorded them; others are refused", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost } = await lostChild(sql, year, c)
      const done = await refund(sql, lost, 120_000, { note: "Bank transfer." })
      const read = async (staff: { id: string }) => {
        await as(sql, staff)
        try {
          const { rows } = await sql.query("select id, amount, refunded_on::text, note, recorded_by_name from public.lead_school_fee_refunds($1)", [lost])
          const table = await sql.query<{ n: number }>("select count(*)::int as n from public.school_fee_refunds where lead_id = $1", [lost])
          return { rows, table: table.rows[0].n }
        } finally {
          await asOwner(sql)
        }
      }
      const expected = [{ id: done.refund_id, amount: 120_000, refunded_on: today, note: "Bank transfer.", recorded_by_name: ACCOUNTANT.name }]
      expect(await read(VIEWER)).toEqual({ rows: expected, table: 1 })
      expect(await read(ADMISSIONS)).toEqual({ rows: expected, table: 1 })
      expect(await refused(sql, APPLICANTS_ONLY, "select * from public.lead_school_fee_refunds($1)", [lost])).toBe("forbidden")
      await as(sql, APPLICANTS_ONLY)
      const hidden = await sql.query<{ n: number }>("select count(*)::int as n from public.school_fee_refunds where lead_id = $1", [lost])
      await asOwner(sql)
      expect(hidden.rows[0].n).toBe(0)
      expect(await refused(sql, VIEWER, "select * from public.lead_school_fee_refunds($1)", [randomUUID()])).toBe("not_found")
    })
  })

  test("Follow-ups' lost rows say whether there is money to give back, and how much only to staff who view payments", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { lost, taker, lostSeatId } = await lostChild(sql, year, c)
      const student = await addCurrentStudent(sql, year, c)
      await lose(sql, student, taker, "orange")
      const lostRows = async (staff: { id: string }) => {
        await as(sql, staff)
        try {
          const { rows } = await sql.query<{ q: { lost: Record<string, unknown>[] } }>("select public.seat_call_queue() as q")
          return rows[0].q.lost
        } finally {
          await asOwner(sql)
        }
      }
      // Admissions Staff view payments (C3, 20270221100100): the net Total paid.
      let rows = await lostRows(ADMISSIONS)
      expect(rows.find((r) => r.lead_id === lost)).toMatchObject({ paid: true, total_paid: 300_000 })
      expect(rows.find((r) => r.lead_id === student)).toMatchObject({ paid: false, total_paid: 0 })

      // Applicants without payments: whether, never how much.
      rows = await lostRows(APPLICANTS_ONLY)
      expect(rows.find((r) => r.lead_id === lost)).toMatchObject({ paid: true, total_paid: null })
      expect(rows.find((r) => r.lead_id === student)).toMatchObject({ paid: false, total_paid: null })
      expect(JSON.stringify(rows)).not.toMatch(/amount|"total_paid":[0-9]/)

      // Part given back while the seat is still lost: the net is left.
      await refundRow(sql, lost, lostSeatId, 100_000)
      rows = await lostRows(ADMISSIONS)
      expect(rows.find((r) => r.lead_id === lost)).toMatchObject({ paid: true, total_paid: 200_000 })

      // Everything given back: nothing left.
      await refundRow(sql, lost, lostSeatId, 200_000)
      rows = await lostRows(ADMISSIONS)
      expect(rows.find((r) => r.lead_id === lost)).toMatchObject({ paid: false, total_paid: 0 })
    })
  })
})

describe("current students the school holds money for", () => {
  test("removal is refused while net Total paid is above zero or a Pre-Form One payment counts", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["STD 7", "FORM 1", "STD 6", "STD 5"])
    await inRolledBackTransaction(async (sql) => {
      const taker = await child(year, c, "Girl")
      await pay(sql, taker, 300_000)
      const REMOVE = "select public.remove_current_student($1)"

      const refunded = await addCurrentStudent(sql, year, c)
      await pay(sql, refunded, 100_000)
      expect(await refused(sql, HEAD, REMOVE, [refunded])).toBe("has_payments")
      const lostSeatId = await lose(sql, refunded, taker, "orange")
      await refundRow(sql, refunded, lostSeatId, 60_000)
      expect(await refused(sql, HEAD, REMOVE, [refunded])).toBe("has_payments")
      await refundRow(sql, refunded, lostSeatId, 40_000)
      expect(await refused(sql, HEAD, REMOVE, [refunded])).toBe("no refusal")

      await asOwner(sql)
      const holds = await sql.query<{ held: boolean }>("select public.lead_holds_money($1) as held", [refunded])
      expect(holds.rows[0].held).toBe(false)
    })
  })

  test("a Fee waived payment alone holds nothing back; a Pre-Form One payment does", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const REMOVE = "select public.remove_current_student($1)"
      const held = async (id: string) => (await sql.query<{ h: boolean }>("select public.lead_holds_money($1) as h", [id])).rows[0].h
      // Written as the owner: the discount and fee rules behind each payment are not what this checks.
      const paid = async (id: string, type: string, amount: number | null) => {
        await asOwner(sql)
        await sql.query("select public.set_audit_actor('system')")
        await sql.query(
          "insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by, request_id) values ($1, $2, $3, $4, $5, $6)",
          [id, type, amount, today, ACCOUNTANT.id, randomUUID()],
        )
      }

      const waived = await addCurrentStudent(sql, year, c)
      await paid(waived, "fee_waived", null)
      expect(await held(waived)).toBe(false)
      expect(await refused(sql, HEAD, REMOVE, [waived])).toBe("no refusal")

      const programme = await addCurrentStudent(sql, year, c)
      await paid(programme, "fee_waived", null)
      await paid(programme, "pre_form_one_fee", 450_000)
      expect(await held(programme)).toBe(true)
      expect(await refused(sql, HEAD, REMOVE, [programme])).toBe("has_payments")
    })
  })
})

// ---------------------------------------------------------------------------
// Races. Each commits its children in the year's paid class.
// ---------------------------------------------------------------------------

/** Two staff sessions at once: `first` runs and holds its locks, `second` starts and waits, then `first` commits. */
async function race(
  first: { staff: { id: string }; query: string; params: unknown[] },
  second: { staff: { id: string }; query: string; params: unknown[] },
): Promise<{ first: string; second: string }> {
  const a = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  const b = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await a.connect()
  await b.connect()
  try {
    await a.query("begin")
    await actAsStaff(a, first.staff.id)
    const firstResult = await a.query(first.query, first.params).then(
      () => "no refusal",
      (error: Error) => error.message,
    )
    const pid = (await a.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid

    await b.query("begin")
    await actAsStaff(b, second.staff.id)
    const racing = b.query(second.query, second.params).then(
      () => "no refusal",
      (error: Error) => error.message,
    )
    await inRolledBackTransaction(async (watch) => {
      for (;;) {
        const { rows } = await watch.query<{ waiting: boolean }>(
          "select exists (select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))) as waiting",
          [pid],
        )
        if (rows[0].waiting) return
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    })
    await a.query(firstResult === "no refusal" ? "commit" : "rollback")
    const secondResult = await racing
    await b.query(secondResult === "no refusal" ? "commit" : "rollback")
    return { first: firstResult, second: secondResult }
  } finally {
    await a.query("rollback").catch(() => {})
    await b.query("rollback").catch(() => {})
    await a.end()
    await b.end()
  }
}

/** A committed lost child who paid 300,000, in the year's paid class. */
async function committedLostChild() {
  const { year, d } = await yearWithPaidClass()
  const taker = await holder(year, d, "Girl", 3)
  const lost = await holder(year, d, "Boy", 2)
  const lostSeatId = await asSystem(async (sql) => lose(sql, lost, taker))
  return { lost, lostSeatId }
}

async function committed(query: string, params: unknown[]) {
  return asSystem(async (sql) => (await sql.query(query, params)).rows)
}

describe("refunds at the same time as other writes", () => {
  test("two refunds with different requests: the first closes the application, the second is refused", async () => {
    const { lost } = await committedLostChild()
    const result = await race(
      { staff: ACCOUNTANT, query: REFUND, params: [lost, 100_000, today, null, randomUUID()] },
      { staff: ACCOUNTANT, query: REFUND, params: [lost, 200_000, today, null, randomUUID()] },
    )
    expect(result).toEqual({ first: "no refusal", second: "lead_closed" })
    expect(await committed("select amount from public.school_fee_refunds where lead_id = $1", [lost])).toEqual([{ amount: 100_000 }])
  })

  test("a payment first: the refund waits and may give back what it added", async () => {
    const { lost } = await committedLostChild()
    const result = await race(
      { staff: ACCOUNTANT, query: PAY, params: [lost, "first_instalment", 200_000, today, randomUUID()] },
      { staff: ACCOUNTANT, query: REFUND, params: [lost, 500_000, today, null, randomUUID()] },
    )
    expect(result).toEqual({ first: "no refusal", second: "no refusal" })
    expect(await committed("select total_paid::int from public.lead_fee_crossings($1)", [lost])).toEqual([{ total_paid: 0 }])
  })

  test("a refund first: the payment waits and finds the application closed", async () => {
    const { lost } = await committedLostChild()
    const result = await race(
      { staff: ACCOUNTANT, query: REFUND, params: [lost, 300_000, today, null, randomUUID()] },
      { staff: ACCOUNTANT, query: PAY, params: [lost, "first_instalment", 200_000, today, randomUUID()] },
    )
    expect(result).toEqual({ first: "no refusal", second: "lead_closed" })
  })

  test("an adjustment first: the refund waits and is refused what the void took away", async () => {
    const { lost } = await committedLostChild()
    const [payment] = await committed("select id from public.school_fee_payments where lead_id = $1", [lost])
    const result = await race(
      { staff: ACCOUNTANT, query: ADJUST, params: [payment.id, "Duplicate entry", true, null, null, null, null, randomUUID()] },
      { staff: ACCOUNTANT, query: REFUND, params: [lost, 300_000, today, null, randomUUID()] },
    )
    expect(result).toEqual({ first: "no refusal", second: "over_total_paid" })
  })

  test("a refund first: the adjustment waits and may not void the payment refunded", async () => {
    const { lost } = await committedLostChild()
    const [payment] = await committed("select id from public.school_fee_payments where lead_id = $1", [lost])
    const result = await race(
      { staff: ACCOUNTANT, query: REFUND, params: [lost, 300_000, today, null, randomUUID()] },
      { staff: ACCOUNTANT, query: ADJUST, params: [payment.id, "Duplicate entry", true, null, null, null, null, randomUUID()] },
    )
    expect(result).toEqual({ first: "no refusal", second: "below_refunds" })
  })
})
