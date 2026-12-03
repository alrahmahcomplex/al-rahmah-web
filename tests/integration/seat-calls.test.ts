import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, holder, named, open, refusal, streamYears, today } from "../support/streams"

// Who keeps a seat, part 1 (#590, slice C1a): a stream holds at most 50,
// calls about orange and lost seats, Lost seats and Follow-ups' two lists.
// Every name is made up. The test years' first instalment was due on
// 2026-11-01 (AMOUNTS), so their orange seats are past protection unless a
// test moves the date. Streams, current students and lost seats are made
// inside each test's rolled-back transaction.

const yearAndClasses = streamYears()

// The children this file commits with a payment (the family who took a
// seat, and a few who lost one) all go in one class of each test year, so
// the file uses up one class a year, not one a test: other files claim the
// same years once this one releases them and need classes nobody holds a
// seat in.
const paidClasses = new Map<number, string>()
/**
 * A year with a class `c` nobody holds a seat in, and the year's class `d`
 * for the paying children. Both are asked for up front, so a year with only
 * one free class is never picked.
 */
async function yearWithPaidClass(): Promise<{ year: number; c: string; d: string }> {
  const { year, classes: [c, spare] } = await yearAndClasses(2)
  const d = paidClasses.get(year) ?? spare
  paidClasses.set(year, d)
  return { year, c, d }
}
const DAY = 24 * 60 * 60 * 1000
const daysAhead = (n: number) => tanzaniaToday(new Date(Date.now() + n * DAY))

let VIEWER: FixtureStaff
beforeAll(async () => {
  // Reads payments, on a role that sees no school: no student on the Follow-ups lists.
  VIEWER = await createThrowawayStaff(["payments.view"], { noSchool: true })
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

type Call = { id: string; lead_id: string; kind: string; outcome: string; promised_on: string | null; lost_seat_id: string | null; note: string | null }

const CALL = "select public.record_seat_call($1, $2, $3, $4, $5, $6) as c"

async function call(
  sql: Client,
  leadId: string,
  kind: string,
  outcome: string,
  promisedOn: string | null = null,
  { note = null, requestId = randomUUID(), staff = ADMISSIONS }: { note?: string | null; requestId?: string; staff?: { id: string } } = {},
): Promise<Call> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ c: Call }>(CALL, [leadId, kind, outcome, promisedOn, note, requestId])
    return rows[0].c
  } finally {
    await asOwner(sql)
  }
}

const callRefusal = (sql: Client, leadId: string, kind: string, outcome: string, promisedOn: string | null, note: string | null = null) =>
  refused(sql, ADMISSIONS, CALL, [leadId, kind, outcome, promisedOn, note, randomUUID()])

async function orangeState(sql: Client, year: number, leadId: string): Promise<string | null> {
  const { rows } = await sql.query<{ state: string }>("select state from public.orange_seats($1, $2)", [year, leadId])
  return rows[0]?.state ?? null
}

type Queue = { orange: Record<string, unknown>[]; lost: Record<string, unknown>[]; waiting_calls: number }

async function queue(sql: Client, staff: { id: string } = ADMISSIONS): Promise<Queue> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ q: Queue }>("select public.seat_call_queue() as q")
    return rows[0].q
  } finally {
    await asOwner(sql)
  }
}

/** A placed current student in a new stream of `className`, the stream full. */
async function orangeSeat(sql: Client, year: number, className: string, takes = "Mixed", gender: "Boy" | "Girl" | null = null) {
  await named(sql)
  const stream = await open(sql, year, className, takes === "Mixed" ? "" : takes.slice(0, 1), takes, 1)
  const student = await addCurrentStudent(sql, year, className, { gender })
  await flushSeats(sql)
  return { stream, student }
}

async function paymentOf(sql: Client, leadId: string): Promise<string> {
  const { rows } = await sql.query<{ id: string }>("select id from public.school_fee_payments where lead_id = $1 limit 1", [leadId])
  return rows[0].id
}

/** Opens a lost seat for `leadId`, as the claim (C1b) will. */
async function lose(
  sql: Client,
  leadId: string,
  takenBy: string,
  { stream = null, rule = "orange" }: { stream?: { id: string; label: string | null; takes: string } | null; rule?: string } = {},
): Promise<string> {
  await asOwner(sql)
  await sql.query("select public.set_audit_actor('system')")
  const { rows } = await sql.query<{ id: string }>(
    `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
     select l.id, l.enrollment_year, l.class_name, $2, $3, $4, $5, $6, $7 from public.leads l where l.id = $1
     returning id`,
    [leadId, stream?.id ?? null, stream?.label ?? null, stream?.takes ?? "Mixed", takenBy, await paymentOf(sql, takenBy), rule],
  )
  return rows[0].id
}

/** Closes a child as Inactive with the triggers off: a current student's closure is otherwise locked (#581). */
async function closeChild(sql: Client, leadId: string) {
  await asOwner(sql)
  await sql.query("set local session_replication_role = replica")
  await sql.query("update public.leads set closure = 'Inactive', closure_reason = 'Duplicate record' where id = $1", [leadId])
  await sql.query("set local session_replication_role = origin")
}

async function lostRow(sql: Client, id: string) {
  const { rows } = await sql.query<{ stream_id: string | null; stream_label: string | null; cleared_at: string | null; cleared_cause: string | null }>(
    "select stream_id, stream_label, cleared_at, cleared_cause from public.lost_seats where id = $1",
    [id],
  )
  return rows[0]
}

describe("a stream holds at most 50", () => {
  test("open, edit and change refuse more than 50 seats; 50 is allowed; the table refuses 51", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const fifty = await open(sql, year, c, "", "Mixed", 50)
      expect(fifty.seats).toBe(50)
      const openRefusal = await refusal(sql, "select public.open_stream($1, $2, 'B', 'Mixed', 51, $3)", [year, c, randomUUID()])
      expect(openRefusal).toBe("too_many_seats")
      expect(await refusal(sql, "select public.edit_stream($1, 'A', 51)", [fifty.id])).toBe("too_many_seats")
      expect(await refusal(sql, "select public.change_stream($1, null, 51, 'Mixed')", [fifty.id])).toBe("too_many_seats")
      expect(
        await refusal(sql, "select public.change_stream($1, null, 50, 'Mixed', 'Mixed', 'B', 51, $2)", [fifty.id, randomUUID()]),
      ).toBe("too_many_seats")
      const other = await open(sql, year, c, "B", "Mixed", 1)
      expect(await refusal(sql, "select public.change_stream($1, null, 50, 'Mixed', null, null, null, null, $2, 51)", [fifty.id, other.id])).toBe(
        "too_many_seats",
      )
      // Allowed at 50 through change_stream's raise.
      expect(await refusal(sql, "select public.change_stream($1, null, 50, 'Mixed', null, null, null, null, $2, 50)", [fifty.id, other.id])).toBe(
        "no refusal",
      )

      await asOwner(sql)
      expect(await refusal(sql, "update public.streams set seats = 51 where id = $1", [fifty.id])).toMatch(/streams_seats_at_most_50/)
      const { rows } = await sql.query<{ validated: boolean }>(
        "select convalidated as validated from pg_constraint where conname = 'streams_seats_at_most_50'",
      )
      expect(rows[0].validated).toBe(true)
    })
  })

  test("a stream holding more children than its seats keeps its seats when changed, never below them", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const stream = await open(sql, year, c, "", "Mixed", 3)
      const children = [
        await addCurrentStudent(sql, year, c),
        await addCurrentStudent(sql, year, c),
        await addCurrentStudent(sql, year, c),
      ]
      await flushSeats(sql)
      // Over by 2, as a claim over the seats will leave it (C1b).
      await sql.query("update public.streams set seats = 1 where id = $1", [stream.id])

      await named(sql)
      const renamed = await sql.query<{ r: { stream: { label: string; seats: number; placed: number } } }>(
        "select public.change_stream($1, 'B', 1, 'Mixed') as r",
        [stream.id],
      )
      expect(renamed.rows[0].r.stream).toMatchObject({ label: "B", seats: 1, placed: 3 })
      expect((await sql.query("select public.edit_stream($1, 'C', 1)", [stream.id])).rowCount).toBe(1)

      await sql.query("savepoint below")
      const below = await sql.query("select public.change_stream($1, 'C', 0, 'Mixed')", [stream.id]).catch((error: { message: string; detail: string }) => error)
      await sql.query("rollback to savepoint below")
      expect(below).toMatchObject({ message: "below_placed" })
      expect(JSON.parse((below as { detail: string }).detail)).toEqual({ placed: 3, least: 1 })
      expect(await refusal(sql, "select public.edit_stream($1, 'C', 0)", [stream.id])).toBe("below_placed")

      // Nobody moved.
      const { rows } = await sql.query<{ n: number }>("select count(*)::int as n from public.seat_placements where stream_id = $1 and lead_id = any ($2)", [
        stream.id,
        children,
      ])
      expect(rows[0].n).toBe(3)
    })
  })

  test("the sync places 50 and no more; a 51st placement is refused stream_full", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const children: string[] = []
      for (let i = 0; i < 51; i++) children.push(await addCurrentStudent(sql, year, c))
      await named(sql)
      const stream = await open(sql, year, c, "", "Mixed", 50)
      expect(stream.placed).toBe(50)

      await asOwner(sql)
      const { rows } = await sql.query<{ lead_id: string }>(
        "select lead_id from public.seat_placements where lead_id = any ($1) and stream_id is null",
        [children],
      )
      expect(rows).toHaveLength(1)
      const placeIt = `update public.seat_placements
         set stream_id = $2, waiting_since = null, waiting_xid = null, waiting_year = null, waiting_class = null
         where lead_id = $1`
      expect(await refusal(sql, placeIt, [rows[0].lead_id, stream.id])).toBe("stream_full")

      // A child with no placement row yet: the insert is refused too.
      const late = await addCurrentStudent(sql, year, c)
      expect(
        await refusal(sql, "insert into public.seat_placements (lead_id, stream_id, cause) values ($1, $2, 'test')", [late, stream.id]),
      ).toBe("stream_full")
    })
  })
})

describe("calls about a seat", () => {
  test("only staff who record follow-ups record a call; it changes the orange seat's state, and the latest call wins", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      expect(await orangeState(sql, year, student)).toBe("not_called")

      expect(await refused(sql, ACCOUNTANT, CALL, [student, "orange", "no_date", null, null, randomUUID()])).toBe("not_permitted")
      expect(await refused(sql, VIEWER, CALL, [student, "orange", "no_date", null, null, randomUUID()])).toBe("not_permitted")

      const first = await call(sql, student, "orange", "no_date", null, { note: "  Will ring back.  " })
      expect(first).toMatchObject({ kind: "orange", outcome: "no_date", promised_on: null, lost_seat_id: null, note: "Will ring back." })
      expect(await orangeState(sql, year, student)).toBe("can_go")

      // A new date keeps the seat again, recorded in the same transaction.
      await call(sql, student, "orange", "pays_by_date", daysAhead(7))
      expect(await orangeState(sql, year, student)).toBe("promised")
      await call(sql, student, "orange", "pays_by_date", today)
      expect(await orangeState(sql, year, student)).toBe("promised")

      // A missed date: the call's date has passed.
      await asOwner(sql)
      const latest = await sql.query<{ id: string }>(
        "select id from public.seat_calls where lead_id = $1 order by recorded_at desc limit 1",
        [student],
      )
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.seat_calls set promised_on = $2 where id = $1", [latest.rows[0].id, tanzaniaToday(new Date(Date.now() - DAY))])
      await sql.query("set local session_replication_role = origin")
      expect(await orangeState(sql, year, student)).toBe("can_go")
      const since = await sql.query<{ since: Date }>("select can_go_since as since from public.orange_seats($1, $2)", [year, student])
      expect(tanzaniaToday(since.rows[0].since)).toBe(today)
    })
  })

  test("a seat stays protected until the day after the first instalment's due date", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      await call(sql, student, "orange", "no_date")
      await asOwner(sql)
      await sql.query("update public.fee_schedules set first_due = $2 where enrollment_year = $1", [year, today])
      expect(await orangeState(sql, year, student)).toBe("protected")
      expect((await queue(sql)).orange.map((r) => r.lead_id)).not.toContain(student)

      // The call was made ten days ago, while the seat was protected; the
      // due date was yesterday. The seat can go from the start of today.
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.seat_calls set recorded_at = now() - interval '10 days' where lead_id = $1", [student])
      await sql.query("set local session_replication_role = origin")
      await sql.query("update public.fee_schedules set first_due = $2 where enrollment_year = $1", [year, tanzaniaToday(new Date(Date.now() - DAY))])
      expect(await orangeState(sql, year, student)).toBe("can_go")
      const since = await sql.query<{ since: Date; start: Date }>(
        "select can_go_since as since, (public.tanzania_today()::timestamp at time zone 'Africa/Dar_es_Salaam') as start from public.orange_seats($1, $2)",
        [year, student],
      )
      expect(since.rows[0].since.getTime()).toBe(since.rows[0].start.getTime())
    })
  })

  test("refuses a wrong outcome, a missing or past date, a date where none belongs, a long note", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      expect(await callRefusal(sql, student, "orange", "refund", null)).toBe("invalid")
      expect(await callRefusal(sql, student, "orange", "whole_fee_by_date", daysAhead(3))).toBe("invalid")
      expect(await callRefusal(sql, student, "orange", "pays_by_date", null)).toBe("invalid")
      expect(await callRefusal(sql, student, "orange", "pays_by_date", tanzaniaToday(new Date(Date.now() - DAY)))).toBe("invalid")
      expect(await callRefusal(sql, student, "orange", "pays_by_date", daysAhead(400))).toBe("invalid")
      expect(await callRefusal(sql, student, "orange", "no_date", daysAhead(3))).toBe("invalid")
      expect(await callRefusal(sql, student, "orange", "no_date", null, "x".repeat(501))).toBe("invalid")
      expect(await callRefusal(sql, student, "seat", "no_date", null)).toBe("invalid")
      expect(await orangeState(sql, year, student)).toBe("not_called")
    })
  })

  test("a retried save hands back the call; the same request for another child is a conflict", async () => {
    const { year, classes: [c, d] } = await yearAndClasses(2)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      const { student: other } = await orangeSeat(sql, year, d)
      const requestId = randomUUID()
      const first = await call(sql, student, "orange", "no_date", null, { requestId })
      const again = await call(sql, student, "orange", "no_date", null, { requestId })
      expect(again.id).toBe(first.id)
      const { rows } = await sql.query<{ n: number }>("select count(*)::int as n from public.seat_calls where lead_id = $1", [student])
      expect(rows[0].n).toBe(1)
      expect(await refused(sql, ADMISSIONS, CALL, [other, "orange", "no_date", null, null, requestId])).toBe("conflict")

      // The same request with another outcome, date or note is a conflict, never the old call.
      expect(await refused(sql, ADMISSIONS, CALL, [student, "orange", "pays_by_date", daysAhead(2), null, requestId])).toBe("conflict")
      const noted = randomUUID()
      await call(sql, student, "orange", "no_date", null, { requestId: noted, note: "First." })
      expect(await refused(sql, ADMISSIONS, CALL, [student, "orange", "no_date", null, "Second.", noted])).toBe("conflict")

      // A save retried after its date has passed hands back the call it made:
      // the date it saved is moved to yesterday, as time would.
      const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
      const dated = randomUUID()
      const promised = await call(sql, student, "orange", "pays_by_date", daysAhead(1), { requestId: dated })
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.seat_calls set promised_on = $2 where id = $1", [promised.id, yesterday])
      await sql.query("set local session_replication_role = origin")
      const late = await call(sql, student, "orange", "pays_by_date", yesterday, { requestId: dated })
      expect(late.id).toBe(promised.id)
      // The same request with only another date is a conflict too.
      expect(await refused(sql, ADMISSIONS, CALL, [student, "orange", "pays_by_date", daysAhead(2), null, dated])).toBe("conflict")
      // A new save with that past date is still refused.
      expect(await callRefusal(sql, student, "orange", "pays_by_date", yesterday)).toBe("invalid")
    })
  })

  test("a call on a seat that is not orange, or a lost seat that is not open, is refused seat_gone", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      // A new student with a Seat priority, and no stream: never orange.
      expect(await callRefusal(sql, payer, "orange", "no_date", null)).toBe("seat_gone")
      // A current student waiting for a seat holds no orange seat.
      await named(sql)
      const waiting = await addCurrentStudent(sql, year, c)
      await flushSeats(sql)
      expect(await callRefusal(sql, waiting, "orange", "no_date", null)).toBe("seat_gone")
      // No lost seat open.
      expect(await callRefusal(sql, student, "lost", "pays_by_date", daysAhead(3))).toBe("seat_gone")
      const lost = await lose(sql, student, payer)
      await asOwner(sql)
      await sql.query("select public.clear_lost_seat($1, 'placed')", [student])
      expect((await lostRow(sql, lost)).cleared_cause).toBe("placed")
      expect(await callRefusal(sql, student, "lost", "pays_by_date", daysAhead(3))).toBe("seat_gone")
    })
  })

  test("a closed child is refused lead_closed", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      await closeChild(sql, student)
      expect(await callRefusal(sql, student, "orange", "no_date", null)).toBe("lead_closed")
    })
  })

  test("a lost call names its lost seat; leaves is only for a current student", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    const lostApplicant = await holder(year, d, "Boy", 2)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const current = await addCurrentStudent(sql, year, c)
      const applicantSeat = await lose(sql, lostApplicant, payer, { rule: "whole_fee" })
      const currentSeat = await lose(sql, current, payer)

      const promised = await call(sql, lostApplicant, "lost", "whole_fee_by_date", daysAhead(5))
      expect(promised).toMatchObject({ kind: "lost", lost_seat_id: applicantSeat, promised_on: daysAhead(5) })
      expect(await callRefusal(sql, lostApplicant, "lost", "leaves", null)).toBe("invalid")
      expect(await callRefusal(sql, lostApplicant, "lost", "no_date", null)).toBe("invalid")
      expect((await call(sql, lostApplicant, "lost", "refund")).outcome).toBe("refund")
      expect((await call(sql, current, "lost", "leaves")).lost_seat_id).toBe(currentSeat)
      expect((await call(sql, current, "lost", "pays_by_date", daysAhead(2))).lost_seat_id).toBe(currentSeat)
    })
  })

  test("calls are never changed or removed", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      const made = await call(sql, student, "orange", "no_date")
      expect(await refusal(sql, "update public.seat_calls set note = 'changed' where id = $1", [made.id])).toBe("update_refused")
      expect(await refusal(sql, "delete from public.seat_calls where id = $1", [made.id])).toBe("delete_refused")
      const { rows } = await sql.query<{ n: number }>(
        "select count(*)::int as n from public.audit_log where table_name = 'seat_calls' and row_id = $1 and lead_id = $2",
        [made.id, student],
      )
      expect(rows[0].n).toBe(1)
      // The table itself refuses what its checks forbid.
      expect(
        await refusal(
          sql,
          `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id)
           values ($1, $2, 'orange', 'leaves', $3, gen_random_uuid())`,
          [student, year, ADMISSIONS.id],
        ),
      ).toMatch(/seat_calls_outcome_check/)
      expect(
        await refusal(
          sql,
          `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id)
           values ($1, $2, 'orange', 'pays_by_date', $3, gen_random_uuid())`,
          [student, year, ADMISSIONS.id],
        ),
      ).toMatch(/seat_calls_date_check/)
      expect(
        await refusal(
          sql,
          `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id)
           values ($1, $2, 'lost', 'refund', $3, gen_random_uuid())`,
          [student, year, ADMISSIONS.id],
        ),
      ).toMatch(/seat_calls_lost_seat_check/)
    })
  })
})

describe("lost seats", () => {
  test("one open lost seat per child; it is cleared when the child is placed again, Declined or moved", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    const declined = await holder(year, d, "Boy", 2)
    const moved = await holder(year, d, "Boy", 2)
    await inRolledBackTransaction(async (sql) => {
      // Placed again: a current student waiting in a full stream gets a seat.
      // Having lost one, they hold a seat only with a Seat priority (C1b), so
      // they paid the deposit while waiting.
      const { stream } = await orangeSeat(sql, year, c)
      await named(sql)
      const waiting = await addCurrentStudent(sql, year, c)
      await flushSeats(sql)
      await as(sql, ACCOUNTANT)
      await sql.query("select public.record_school_fee_payment($1, 'initial_deposit', 300000, $2, $3)", [waiting, today, randomUUID()])
      const waitingSeat = await lose(sql, waiting, payer, { stream })
      await named(sql)
      await sql.query("select public.change_stream($1, null, 2, 'Mixed')", [stream.id])
      await asOwner(sql)
      expect(await lostRow(sql, waitingSeat)).toMatchObject({ cleared_cause: "placed" })

      // Declined.
      const declinedSeat = await lose(sql, declined, payer, { rule: "whole_fee" })
      await as(sql, MANAGER)
      await sql.query("select public.decline_lead($1, 'Other', 'Not coming')", [declined])
      await asOwner(sql)
      expect(await lostRow(sql, declinedSeat)).toMatchObject({ cleared_cause: "declined" })

      // Moved to another class.
      const movedSeat = await lose(sql, moved, payer, { rule: "whole_fee" })
      await sql.query("update public.leads set class_name = $2 where id = $1", [moved, c])
      expect(await lostRow(sql, movedSeat)).toMatchObject({ cleared_cause: "moved" })

      // A cleared row stays cleared, and nothing else in a row changes.
      expect(await refusal(sql, "update public.lost_seats set cleared_cause = 'refunded' where id = $1", [movedSeat])).toBe("update_refused")
      expect(await refusal(sql, "update public.lost_seats set rule = 'orange' where id = $1", [declinedSeat])).toBe("update_refused")
      expect(await refusal(sql, "delete from public.lost_seats where id = $1", [declinedSeat])).toBe("delete_refused")
    })
  })

  test("the second open lost seat of a child is refused", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c)
      await lose(sql, student, payer)
      await sql.query("savepoint second")
      const second = await lose(sql, student, payer).catch((error: { constraint?: string }) => error)
      await sql.query("rollback to savepoint second")
      expect(second).toMatchObject({ constraint: "lost_seats_one_open" })
    })
  })

  test("deleting a stream lets go of its lost seats and keeps the stream's label", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      // A Boys stream only: a child with no Boy or girl answer waits, and stays lost.
      const empty = await open(sql, year, c, "B", "Boys", 1)
      const student = await addCurrentStudent(sql, year, c)
      const lost = await lose(sql, student, payer, { stream: empty })
      expect(await lostRow(sql, lost)).toMatchObject({ stream_id: empty.id, stream_label: "B" })
      // The stream may only be let go of, never pointed elsewhere.
      expect(await refusal(sql, "update public.lost_seats set stream_id = gen_random_uuid() where id = $1", [lost])).toBe("update_refused")

      await named(sql)
      await sql.query("select public.delete_stream($1)", [empty.id])
      await asOwner(sql)
      expect(await lostRow(sql, lost)).toMatchObject({ stream_id: null, stream_label: "B", cleared_at: null })
    })
  })
})

describe("Follow-ups' Orange seats and Lost seats", () => {
  test("a role that sees no school is shown no seat; the lists name no family who took a seat and no money", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    const lostApplicant = await holder(year, d, "Boy", 2)
    await inRolledBackTransaction(async (sql) => {
      const { student, stream } = await orangeSeat(sql, year, c)
      const lost = await lose(sql, lostApplicant, payer, { rule: "whole_fee" })
      expect(await queue(sql, VIEWER)).toEqual({ orange: [], lost: [], waiting_calls: 0 })
      const before = await queue(sql, ACCOUNTANT)
      const orangeRow = before.orange.find((r) => r.lead_id === student)
      expect(orangeRow).toMatchObject({ class_name: c, stream_id: stream.id, state: "not_called", call: null })
      const lostRowListed = before.lost.find((r) => r.lead_id === lostApplicant)
      expect(lostRowListed).toMatchObject({ lost_seat_id: lost, rule: "whole_fee", current_student: false, call: null })
      // Whether the family has money to give back (C1c), and how much only
      // to staff who view payments, as the Accountant does (C3).
      expect(typeof lostRowListed?.paid).toBe("boolean")
      expect(typeof lostRowListed?.total_paid).toBe("number")
      for (const key of Object.keys(lostRowListed ?? {}).filter((k) => k !== "paid" && k !== "total_paid"))
        expect(key).not.toMatch(/taken|paid|amount|fee|refund/)
      for (const key of Object.keys(orangeRow ?? {})) expect(key).not.toMatch(/taken|paid|amount|fee|refund/)
      // The year's first instalment due date, for the list's caption (C3).
      const due = await sql.query<{ first_due: string }>("select first_due::text from public.fee_schedules where enrollment_year = $1", [year])
      expect(orangeRow?.first_due).toBe(due.rows[0].first_due)

      await call(sql, student, "orange", "no_date", null, { note: "Parent unsure." })
      await call(sql, lostApplicant, "lost", "refund")
      const after = await queue(sql)
      expect(after.orange.find((r) => r.lead_id === student)).toMatchObject({
        state: "can_go",
        call: { outcome: "no_date", note: "Parent unsure.", called_by: ADMISSIONS.id, called_by_name: ADMISSIONS.name },
      })
      expect(after.lost.find((r) => r.lead_id === lostApplicant)).toMatchObject({ call: { outcome: "refund" } })
      expect(before.waiting_calls - after.waiting_calls).toBe(2)
    })
  })

  test("an orange seat is listed only when its class has no empty seat for it", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      // A full Boys stream next to a Girls stream with an empty seat: listed.
      const { student: boy } = await orangeSeat(sql, year, c, "Boys", "Boy")
      await named(sql)
      await open(sql, year, c, "G", "Girls", 1)
      expect((await queue(sql)).orange.map((r) => r.lead_id)).toContain(boy)

      // A Mixed stream with an empty seat takes boys too: not listed.
      await named(sql)
      const mixed = await open(sql, year, c, "M", "Mixed", 1)
      expect((await queue(sql)).orange.map((r) => r.lead_id)).not.toContain(boy)

      // A first girl takes the Girls seat (it comes first). The Mixed seat
      // stays empty and takes either side: nobody is listed.
      await named(sql)
      const girl = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      await flushSeats(sql)
      let listed = (await queue(sql)).orange.map((r) => r.lead_id)
      expect(listed).not.toContain(boy)
      expect(listed).not.toContain(girl)

      // A second girl takes the Mixed seat: no empty seat for either side.
      await named(sql)
      const second = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      await flushSeats(sql)
      const placed = await sql.query<{ stream_id: string }>("select stream_id from public.seat_placements where lead_id = $1", [second])
      expect(placed.rows[0].stream_id).toBe(mixed.id)
      listed = (await queue(sql)).orange.map((r) => r.lead_id)
      expect(listed).toEqual(expect.arrayContaining([boy, girl, second]))
    })
  })

  test("a Mixed seat is listed when either side has no empty seat", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student: boy } = await orangeSeat(sql, year, c, "Boys", "Boy")
      await named(sql)
      await open(sql, year, c, "M", "Mixed", 1)
      const girl = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      await flushSeats(sql)
      await named(sql)
      await open(sql, year, c, "G", "Girls", 1)
      // Boys: none empty. Girls: one empty in G. The girl in the Mixed
      // stream sits in a seat a boy could take.
      const listed = (await queue(sql)).orange.map((r) => r.lead_id)
      expect(listed).toEqual(expect.arrayContaining([boy, girl]))
    })
  })

  test("a closed child is not listed", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      expect((await queue(sql)).orange.map((r) => r.lead_id)).toContain(student)
      await closeChild(sql, student)
      expect((await queue(sql)).orange.map((r) => r.lead_id)).not.toContain(student)
    })
  })
})

describe("what the first review found untested", () => {
  test("a placed current student who pays the deposit holds no orange seat: not listed, and a call is refused seat_gone", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      const { student } = await orangeSeat(sql, year, c)
      expect(await orangeState(sql, year, student)).toBe("not_called")
      await as(sql, ACCOUNTANT)
      await sql.query("select public.record_school_fee_payment($1, 'initial_deposit', 300000, $2, $3)", [student, today, randomUUID()])
      await asOwner(sql)
      expect(await orangeState(sql, year, student)).toBeNull()
      expect((await queue(sql)).orange.map((r) => r.lead_id)).not.toContain(student)
      expect(await callRefusal(sql, student, "orange", "no_date", null)).toBe("seat_gone")
    })
  })

  test("a second lost seat starts with no call, whatever was said about the first", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c)
      await lose(sql, student, payer)
      await call(sql, student, "lost", "pays_by_date", daysAhead(3))
      const called = await queue(sql)
      expect(called.lost.find((r) => r.lead_id === student)).toMatchObject({ call: { outcome: "pays_by_date" } })

      await asOwner(sql)
      await sql.query("select public.clear_lost_seat($1, 'placed')", [student])
      const second = await lose(sql, student, payer)
      const again = await queue(sql)
      expect(again.lost.find((r) => r.lead_id === student)).toMatchObject({ lost_seat_id: second, call: null })
      expect(again.waiting_calls - called.waiting_calls).toBe(1)
    })
  })

  test("a role that sees no school reads no lost seat and no call", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c)
      const lost = await lose(sql, student, payer)
      await call(sql, student, "lost", "leaves")
      const read = async (staff: { id: string }) => {
        await as(sql, staff)
        try {
          const calls = await sql.query<{ n: number }>("select count(*)::int as n from public.seat_calls where lead_id = $1", [student])
          const seats = await sql.query<{ n: number }>("select count(*)::int as n from public.lost_seats where id = $1", [lost])
          return { calls: calls.rows[0].n, seats: seats.rows[0].n }
        } finally {
          await asOwner(sql)
        }
      }
      expect(await read(VIEWER)).toEqual({ calls: 0, seats: 0 })
      expect(await read(ACCOUNTANT)).toEqual({ calls: 1, seats: 1 })
    })
  })

  test("a closed child's lost seat is not listed", async () => {
    const { year, c, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c)
      await lose(sql, student, payer)
      expect((await queue(sql)).lost.map((r) => r.lead_id)).toContain(student)
      await closeChild(sql, student)
      expect((await queue(sql)).lost.map((r) => r.lead_id)).not.toContain(student)
    })
  })

  test("a child moved to another Enrollment year leaves Lost seats", async () => {
    const { year, d } = await yearWithPaidClass()
    const payer = await holder(year, d, "Girl", 3)
    const moved = await holder(year, d, "Boy", 2)
    await inRolledBackTransaction(async (sql) => {
      const lost = await lose(sql, moved, payer, { rule: "whole_fee" })
      await sql.query("update public.leads set enrollment_year = $2 where id = $1", [moved, year + 1])
      expect(await lostRow(sql, lost)).toMatchObject({ cleared_cause: "moved" })
    })
  })
})
