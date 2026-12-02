import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { afterAll, describe, expect, onTestFinished, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { saveFeeAmounts } from "@/lib/services/fees"
import { recordInterviewResult, registerForInterview } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"

import { addCurrentStudent, flushSeats } from "../../support/current-students"
import { actAsStaff, asSystem, inRolledBackTransaction, signedIn } from "../../support/db"
import { claimFeeYear } from "../../support/fee-years"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../../support/fixtures"
import { AMOUNTS, removeStreams } from "../../support/streams"

// Who keeps a seat, part 2 (#590, slice C1b), with real sessions: two
// payments at once never put 51 in a stream or give one seat to two
// children. Each test commits a class of current students and streams, and
// holds lead rows and the seat lock in open transactions, which no other test
// may meet, so this file runs in integration-serial: after every other file,
// and alone. At the end it removes its streams and declines the children it
// committed, so the classes hold no seat for a later run. Made-up names only.

const DAY = 24 * 60 * 60 * 1000
const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))
const daysAgo = (n: number) => tanzaniaToday(new Date(Date.now() - n * DAY))
const daysAhead = (n: number) => tanzaniaToday(new Date(Date.now() + n * DAY))

function session(): Client {
  const client = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  onTestFinished(async () => {
    await client.query("rollback").catch(() => {})
    await client.end().catch(() => {})
  })
  return client
}

const years: number[] = []
const committed: string[] = []

async function yearWithSchedule(): Promise<number> {
  const claim = await claimFeeYear()
  onTestFinished(claim.release)
  const saved = await saveFeeAmounts(await signedIn(ACCOUNTANT), claim.year, AMOUNTS)
  if (!saved.ok) throw new Error(`schedule failed: ${JSON.stringify(saved.error)}`)
  years.push(claim.year)
  return claim.year
}

// Local databases keep every committed lead, and fee test years are reused,
// so each test takes a class where nobody in its year holds a seat yet.
async function emptyClass(year: number): Promise<string> {
  const { rows } = await asSystem((sql) =>
    sql.query<{ class_name: string }>("select distinct class_name::text from public.seat_holders($1)", [year]),
  )
  const taken = new Set(rows.map((r) => r.class_name))
  const free = ["FORM 1", "FORM 2", "FORM 3", "STD 1", "STD 2", "STD 3", "STD 4", "STD 5", "STD 6", "STD 7", "KG 1", "KG 2"].find((c) => !taken.has(c))
  if (!free) throw new Error(`every class of ${year} has seat holders`)
  return free
}

/** A boy who passed his interview, with no payment. */
async function child(year: number, className: string): Promise<string> {
  const admissions = await signedIn(ADMISSIONS)
  const created = await createLead(admissions, {
    guardian: { contact: { fullName: `Claim Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone: `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}` } },
    student: { fullName: `Claim ${randomUUID().slice(0, 8)}`, className: className as never, enrollmentYear: thisYear + 1, dayOrBoarding: "Day", gender: "Boy" },
    start: { kind: "walk-in", visitDate: daysAgo(1) },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  const registered = await registerForInterview(admissions, id)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const recorded = await recordInterviewResult(admissions, registered.data.interviewId, { interviewDate: today, result: "Passed", score: 80 })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [id, year]))
  committed.push(id)
  return id
}

/**
 * Commits one stream of `seats` in the class with `students` current
 * students placed in it, the first ones paying `payments` (the deposit
 * amounts, in order). Returns the students in the order added.
 */
async function committedClass(year: number, cls: string, seats: number, students: number, payments: number[] = []): Promise<string[]> {
  const sql = session()
  await sql.connect()
  await sql.query("begin")
  await sql.query("select public.set_audit_actor('system')")
  await actAsStaff(sql, MANAGER.id)
  await sql.query("select public.open_stream($1, $2, 'A', 'Mixed', $3, $4)", [year, cls, seats, randomUUID()])
  const ids: string[] = []
  for (let i = 0; i < students; i++) ids.push(await addCurrentStudent(sql, year, cls, { gender: "Boy" }))
  await flushSeats(sql)
  for (const [i, amount] of payments.entries()) {
    await actAsStaff(sql, ACCOUNTANT.id)
    await sql.query("select public.record_school_fee_payment($1, 'initial_deposit', $2, $3, $4)", [ids[i], amount, daysAgo(5 - i), randomUUID()])
    await sql.query("reset role")
  }
  await sql.query("commit")
  committed.push(...ids)
  return ids
}

/** Records the parent's answer about an orange seat, committed. */
async function callOrange(leadId: string, outcome: string, promisedOn: string | null = null) {
  const sql = session()
  await sql.connect()
  await sql.query("begin")
  await actAsStaff(sql, ADMISSIONS.id)
  await sql.query("select public.record_seat_call($1, 'orange', $2, $3, null, $4)", [leadId, outcome, promisedOn, randomUUID()])
  await sql.query("commit")
}

/** An open transaction acting as `staff`, with its backend's pid. */
async function opened(staff: { id: string }): Promise<Client & { pid: number }> {
  const sql = session()
  await sql.connect()
  await sql.query("set lock_timeout = '10s'")
  const pid = (await sql.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid
  await sql.query("begin")
  await actAsStaff(sql, staff.id)
  return Object.assign(sql, { pid })
}

const RECORD = "select public.record_school_fee_payment($1, $2, $3, $4, $5, $6, $7)"
const outcome = (run: Promise<unknown>) => run.then(() => "no refusal", (error: Error) => error.message)

/** Resolves once `pid` waits on a lock. */
async function waiting(pid: number) {
  for (let i = 0; i < 200; i++) {
    const blocked = await asSystem((sql) =>
      sql.query<{ n: number }>("select cardinality(pg_blocking_pids($1))::int as n", [pid]),
    )
    if (blocked.rows[0].n > 0) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`session ${pid} never waited`)
}

async function placedIn(year: number, cls: string): Promise<number> {
  const { rows } = await asSystem((sql) =>
    sql.query<{ n: number }>(
      "select count(*)::int as n from public.seat_placements p join public.streams s on s.id = p.stream_id where s.enrollment_year = $1 and s.class_name = $2",
      [year, cls],
    ),
  )
  return rows[0].n
}

async function streamOf(leadId: string): Promise<string | null> {
  const { rows } = await asSystem((sql) =>
    sql.query<{ label: string | null }>(
      "select s.label from public.seat_placements p left join public.streams s on s.id = p.stream_id where p.lead_id = $1",
      [leadId],
    ),
  )
  return rows[0]?.label ?? null
}

afterAll(async () => {
  await removeStreams(years)
  if (committed.length === 0) return
  // Declined children hold no seat, so a later run finds these classes empty.
  // The triggers that guard a current student are off for this one write.
  await asSystem(async (sql) => {
    await sql.query("set local session_replication_role = replica")
    await sql.query("update public.leads set status = 'Declined', declined_reason = 'Other', declined_explanation = 'Test over' where id = any ($1) and status <> 'Declined'", [committed])
  })
})

describe("two payments at once", () => {
  test("for the last place below 50: one goes over the seats, the other is refused, and the stream holds 50", async () => {
    const year = await yearWithSchedule()
    const cls = await emptyClass(year)
    await committedClass(year, cls, 49, 49)
    const [first, second] = [await child(year, cls), await child(year, cls)]

    const a = await opened(ACCOUNTANT)
    const b = await opened(ACCOUNTANT)
    await a.query(RECORD, [first, "initial_deposit", 300_000, today, randomUUID(), "over", null])
    const paying = outcome(b.query(RECORD, [second, "initial_deposit", 300_000, today, randomUUID(), "over", null]))
    await waiting(b.pid)
    await a.query("commit")
    expect(await paying).toBe("needs_new_stream")
    await b.query("rollback")

    expect([await streamOf(first), await streamOf(second)]).toEqual(["A", null])
    expect(await placedIn(year, cls)).toBe(50)
  })

  test("at 50, two whole fees reviewed against the same child: the first takes the seat, the second is refused and takes the next on review", async () => {
    const year = await yearWithSchedule()
    const cls = await emptyClass(year)
    const [least, next] = await committedClass(year, cls, 50, 50, [300_000, 600_000])
    const [first, second] = [await child(year, cls), await child(year, cls)]
    const fee = (await asSystem((sql) => sql.query<{ f: number }>("select school_fee as f from public.lead_fee_amounts($1)", [first]))).rows[0].f

    const a = await opened(ACCOUNTANT)
    const b = await opened(ACCOUNTANT)
    await a.query(RECORD, [first, "full_payment", fee, today, randomUUID(), "whole_fee", least])
    const paying = outcome(b.query(RECORD, [second, "full_payment", fee, today, randomUUID(), "whole_fee", least]))
    await waiting(b.pid)
    await a.query("commit")
    expect(await paying).toBe("seat_outcome_changed")
    await b.query("rollback")

    const again = await opened(ACCOUNTANT)
    await again.query(RECORD, [second, "full_payment", fee, today, randomUUID(), "whole_fee", next])
    await again.query("commit")
    expect([await streamOf(first), await streamOf(second), await streamOf(least), await streamOf(next)]).toEqual(["A", "A", null, null])
    expect(await placedIn(year, cls)).toBe(50)
  })

  test("for one orange seat: one takes it, the other is refused", async () => {
    const year = await yearWithSchedule()
    const cls = await emptyClass(year)
    const [orange] = await committedClass(year, cls, 1, 1)
    await callOrange(orange, "no_date")
    const [first, second] = [await child(year, cls), await child(year, cls)]

    const a = await opened(ACCOUNTANT)
    const b = await opened(ACCOUNTANT)
    await a.query(RECORD, [first, "initial_deposit", 300_000, today, randomUUID(), "orange", orange])
    const paying = outcome(b.query(RECORD, [second, "initial_deposit", 300_000, today, randomUUID(), "orange", orange]))
    await waiting(b.pid)
    await a.query("commit")
    // The seat is gone; the second would now go over the seats.
    expect(await paying).toBe("seat_outcome_changed")
    await b.query("rollback")
    expect([await streamOf(first), await streamOf(second), await streamOf(orange)]).toEqual(["A", null, null])
    const lost = await asSystem((sql) => sql.query("select 1 from public.lost_seats where lead_id = $1 and cleared_at is null", [orange]))
    expect(lost.rowCount).toBe(1)
  })
})

describe("a claim beside the orange child", () => {
  test("racing the orange child's own payment: the parent's payment wins, and a busy row refuses the claim seat_busy", async () => {
    const year = await yearWithSchedule()
    const cls = await emptyClass(year)
    const [orange] = await committedClass(year, cls, 1, 1)
    await callOrange(orange, "no_date")
    const [payer] = [await child(year, cls)]

    // The parent pays first and holds the seat lock until the commit.
    const own = await opened(ACCOUNTANT)
    await own.query(RECORD, [orange, "initial_deposit", 300_000, today, randomUUID(), null, null])
    const claim = await opened(ACCOUNTANT)
    const paying = outcome(claim.query(RECORD, [payer, "initial_deposit", 300_000, today, randomUUID(), "orange", orange]))
    await waiting(claim.pid)
    await own.query("commit")
    expect(await paying).toBe("seat_outcome_changed")
    await claim.query("rollback")
    expect(await streamOf(orange)).toBe("A")

    // Another orange seat whose child's row another transaction holds,
    // without the seat lock: the claim never waits for it.
    const cls2 = await emptyClass(year)
    const [busy] = await committedClass(year, cls2, 1, 1)
    await callOrange(busy, "no_date")
    const other = await child(year, cls2)
    const holding = session()
    await holding.connect()
    await holding.query("begin")
    await holding.query("select 1 from public.leads where id = $1 for update", [busy])
    const blocked = await opened(ACCOUNTANT)
    expect(await outcome(blocked.query(RECORD, [other, "initial_deposit", 300_000, today, randomUUID(), "orange", busy]))).toBe("seat_busy")
    await blocked.query("rollback")
    await holding.query("rollback")
    expect(await streamOf(busy)).toBe("A")
  })

  test("a call racing a claim: whichever takes the seat lock first decides", async () => {
    const year = await yearWithSchedule()
    const cls = await emptyClass(year)
    const [first] = await committedClass(year, cls, 1, 1)
    const secondClass = await emptyClass(year)
    const [second] = await committedClass(year, secondClass, 1, 1)
    await callOrange(first, "no_date")
    await callOrange(second, "no_date")
    const [payerOne, payerTwo] = [await child(year, cls), await child(year, secondClass)]

    // The call first: a new date keeps the seat, so the claim is refused.
    const caller = await opened(ADMISSIONS)
    await caller.query("select public.record_seat_call($1, 'orange', 'pays_by_date', $2, null, $3)", [first, daysAhead(5), randomUUID()])
    const claim = await opened(ACCOUNTANT)
    const paying = outcome(claim.query(RECORD, [payerOne, "initial_deposit", 300_000, today, randomUUID(), "orange", first]))
    await waiting(claim.pid)
    await caller.query("commit")
    expect(await paying).toBe("seat_outcome_changed")
    await claim.query("rollback")
    expect(await streamOf(first)).toBe("A")

    // The claim first: the call is refused, the seat being gone.
    const claimFirst = await opened(ACCOUNTANT)
    await claimFirst.query(RECORD, [payerTwo, "initial_deposit", 300_000, today, randomUUID(), "orange", second])
    const late = await opened(ADMISSIONS)
    const calling = outcome(late.query("select public.record_seat_call($1, 'orange', 'pays_by_date', $2, null, $3)", [second, daysAhead(5), randomUUID()]))
    await waiting(late.pid)
    await claimFirst.query("commit")
    expect(await calling).toBe("seat_gone")
    await late.query("rollback")
    expect([await streamOf(payerTwo), await streamOf(second)]).toEqual(["A", null])
  })
})

describe("an Enrolled child once the year started", () => {
  test("the whole fee never takes their seat", async () => {
    // Test years lie ahead, and a start must fall in January of its year, so
    // this test uses 2026, whose January has passed: its Fee schedule, stream
    // and children exist only inside this rolled-back transaction, which no
    // other file meets while this serial file runs.
    const year = 2026
    const cls = "FORM 2"
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      expect((await sql.query("select 1 from public.seat_holders($1) where class_name = $2", [year, cls])).rowCount).toBe(0)
      await actAsStaff(sql, ACCOUNTANT.id)
      await sql.query("select public.save_fee_schedule($1, $2)", [
        year,
        {
          bands: Object.fromEntries(
            Object.entries(AMOUNTS.bands ?? {}).map(([band, fee]) => [band, { day_fee: fee?.day, boarding_fee: fee?.boarding }]),
          ),
          first_share: AMOUNTS.split?.first,
          second_share: AMOUNTS.split?.second,
          third_share: AMOUNTS.split?.third,
          first_due: "2025-11-01",
          second_due: "2026-04-01",
          third_due: "2026-06-01",
          minimum_deposit: AMOUNTS.minimumDeposit,
          pre_form_one_day_fee: AMOUNTS.preFormOne?.day,
          pre_form_one_boarding_fee: AMOUNTS.preFormOne?.boarding,
        },
      ])
      await sql.query("reset role")
      await sql.query("update public.fee_schedules set academic_year_start = '2026-01-12' where enrollment_year = $1", [year])
      await actAsStaff(sql, MANAGER.id)
      await sql.query("select public.open_stream($1, $2, 'A', 'Mixed', 50, $3)", [year, cls, randomUUID()])
      const students: string[] = []
      for (let i = 0; i < 52; i++) students.push(await addCurrentStudent(sql, year, cls, { gender: "Boy" }))
      await flushSeats(sql)
      // Fifty sit, by Admission Number; the other two wait, and pay the whole fee.
      const unplaced = await sql.query<{ id: string }>("select lead_id as id from public.seat_placements where lead_id = any ($1) and stream_id is null", [students])
      const payers = unplaced.rows.map((r) => r.id)
      expect(payers).toHaveLength(2)
      const [enrolled, deposit] = students.filter((id) => !payers.includes(id))
      const fee = (await sql.query<{ f: number }>("select school_fee as f from public.lead_fee_amounts($1)", [enrolled])).rows[0].f

      await actAsStaff(sql, ACCOUNTANT.id)
      await sql.query(RECORD, [enrolled, "first_instalment", Math.ceil(fee * 0.4), today, randomUUID(), null, null])
      await sql.query(RECORD, [deposit, "initial_deposit", 300_000, today, randomUUID(), null, null])
      await sql.query("reset role")
      expect((await sql.query<{ status: string }>("select status::text from public.leads where id = $1", [enrolled])).rows[0].status).toBe("Enrolled")

      // The deposit child goes; then nothing can, though the Enrolled child
      // paid less than the whole fee. A waiting child is never refused: the
      // second payment is kept and the child goes on waiting.
      await actAsStaff(sql, ACCOUNTANT.id)
      await sql.query(RECORD, [payers[0], "full_payment", fee, today, randomUUID(), "whole_fee", deposit])
      const kept = await sql.query<{ r: { seat: { case: string } } }>(`${RECORD} as r`, [payers[1], "full_payment", fee, today, randomUUID(), "waits", null])
      expect(kept.rows[0].r.seat.case).toBe("waits")
      await sql.query("reset role")
      const where = await sql.query<{ id: string; stream_id: string | null }>("select lead_id as id, stream_id from public.seat_placements where lead_id = any ($1)", [
        [enrolled, deposit, ...payers],
      ])
      const placed = Object.fromEntries(where.rows.map((r) => [r.id, r.stream_id !== null]))
      expect([placed[enrolled], placed[deposit], placed[payers[0]], placed[payers[1]]]).toEqual([true, false, true, false])
    })
  })
})
