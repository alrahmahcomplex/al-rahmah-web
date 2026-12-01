import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"

import { addCurrentStudent, flushSeats, type CurrentStudentInput } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, daysAgo, named, open, placements, refusal, streamYears, today } from "../support/streams"

// Who keeps a seat, part 2 (#590, slice C1b): the order in which a paying
// child takes a seat. An empty seat; an orange seat that can go; over the
// seats up to 50; at 50 only the whole fee, from the child who paid the
// smallest share; otherwise a new stream. Every name is made up. Each test
// works inside its own rolled-back transaction: the new students are
// committed with no payment, so they hold no seat outside the test, and the
// current students and payments exist only inside it. The test years' first
// instalment was due on 2026-11-01 (AMOUNTS), so an orange seat whose parent
// gave no date can go.

const yearAndClasses = streamYears()
const DAY = 24 * 60 * 60 * 1000
const daysAhead = (n: number) => tanzaniaToday(new Date(Date.now() + n * DAY))

// Records payments and reads applicants, without leads.view: no names.
let PAYMENTS_ONLY: FixtureStaff
beforeAll(async () => {
  PAYMENTS_ONLY = await createThrowawayStaff(["payments.record", "payments.view"])
})

type Seat = {
  case: string
  stream: { id: string; label: string | null; takes: string; seats: number } | null
  over_by: number
  seated_first: number
  held_seat: boolean
  loser: { lead_id: string; admission_number: string; student_name: string | null } | null
}

async function as(sql: Client, staff: { id: string }) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
}

/** What the review shows for a payment. */
async function preview(sql: Client, leadId: string, type: string, amount: number | null, staff: { id: string } = ACCOUNTANT): Promise<Seat> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ p: { seat: Seat } }>("select public.preview_school_fee_payment($1, $2, $3, $4) as p", [leadId, type, amount, today])
    return rows[0].p.seat
  } finally {
    await asOwner(sql)
  }
}

type Expected = { case: string; loser?: string | null } | null

const RECORD = "select public.record_school_fee_payment($1, $2, $3, $4, $5, $6, $7) as r"

/** Records a payment with the case the review showed; throws on a refusal. */
async function pay(
  sql: Client,
  leadId: string,
  type: string,
  amount: number | null,
  expected: Expected = null,
  { staff = ACCOUNTANT, paidOn = today }: { staff?: { id: string }; paidOn?: string } = {},
): Promise<{ payment_id: string; seat: Seat | null }> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ r: { payment_id: string; seat: Seat | null } }>(RECORD, [
      leadId, type, amount, paidOn, randomUUID(), expected?.case ?? null, expected?.loser ?? null,
    ])
    return rows[0].r
  } finally {
    await asOwner(sql)
  }
}

/** The refusal a payment meets, or "no refusal"; rolled back either way. */
async function payRefusal(sql: Client, leadId: string, type: string, amount: number | null, expected: Expected = null): Promise<string> {
  await as(sql, ACCOUNTANT)
  try {
    return await refusal(sql, RECORD, [leadId, type, amount, today, randomUUID(), expected?.case ?? null, expected?.loser ?? null])
  } finally {
    await asOwner(sql)
  }
}

/**
 * `n` current students, synced once. With `inTurn`, each is synced as it is
 * added, so they take the streams in the order added; the seat lock is held
 * longer, so only small classes ask for it.
 */
async function currents(
  sql: Client,
  year: number,
  className: string,
  n: number,
  input: CurrentStudentInput = {},
  { inTurn = false }: { inTurn?: boolean } = {},
): Promise<string[]> {
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    ids.push(await addCurrentStudent(sql, year, className, input))
    if (inTurn) await flushSeats(sql)
  }
  if (!inTurn) await flushSeats(sql)
  return ids
}

async function call(sql: Client, leadId: string, outcome: string, promisedOn: string | null = null) {
  await as(sql, ADMISSIONS)
  try {
    await sql.query("select public.record_seat_call($1, 'orange', $2, $3, null, $4)", [leadId, outcome, promisedOn, randomUUID()])
  } finally {
    await asOwner(sql)
  }
}

type LostRow = { lead_id: string; rule: string; stream_id: string | null; stream_label: string | null; taken_by_lead_id: string; taken_by_payment_id: string; cleared_cause: string | null }

async function lostRows(sql: Client, leadId: string): Promise<LostRow[]> {
  const { rows } = await sql.query<LostRow>(
    "select lead_id, rule, stream_id, stream_label, taken_by_lead_id, taken_by_payment_id, cleared_cause from public.lost_seats where lead_id = $1 order by lost_at",
    [leadId],
  )
  return rows
}

async function waitingIn(sql: Client, leadId: string): Promise<string | null> {
  const { rows } = await sql.query<{ waiting_class: string | null }>("select waiting_class::text from public.seat_placements where lead_id = $1", [leadId])
  return rows[0]?.waiting_class ?? null
}

async function holds(sql: Client, year: number, leadId: string): Promise<boolean> {
  const { rows } = await sql.query("select 1 from public.seat_holders($1) h where h.lead_id = $2", [year, leadId])
  return rows.length > 0
}

async function feeOf(sql: Client, leadId: string): Promise<number> {
  const { rows } = await sql.query<{ school_fee: number }>("select school_fee from public.lead_fee_amounts($1)", [leadId])
  return rows[0].school_fee
}

type Outlook = { waiting: boolean; blocked: boolean; no_empty_seat: boolean }

async function outlook(sql: Client, leadId: string): Promise<Outlook> {
  await as(sql, MANAGER)
  try {
    return (await sql.query<{ o: Outlook }>("select public.lead_seat_outlook($1) as o", [leadId])).rows[0].o
  } finally {
    await asOwner(sql)
  }
}

describe("step 1: an empty seat", () => {
  test("a payment takes an empty seat, with no case sent; nobody loses one", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 2)
      await currents(sql, year, c, 1)
      expect(await preview(sql, payer, "initial_deposit", 300_000)).toMatchObject({
        case: "empty",
        stream: { label: "A" },
        over_by: 0,
        loser: null,
        held_seat: false,
      })
      const recorded = await pay(sql, payer, "initial_deposit", 300_000)
      expect(recorded.seat).toMatchObject({ case: "empty", stream: { label: "A" } })
      expect(await placements(sql, [payer])).toEqual({ [payer]: "A" })
    })
  })
})

describe("step 2: an orange seat", () => {
  test("the orange seat that could go earliest goes first, never a promised or uncalled one; the review's case and child must match", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const [first, second, third] = [await child(year, c, "Boy"), await child(year, c, "Girl"), await child(year, c, "Boy")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      for (const label of ["A", "B", "C", "D"]) await open(sql, year, c, label, "Mixed", 1)
      // One current student in each stream, in order.
      const [inA, inB, inC, inD] = await currents(sql, year, c, 4, {}, { inTurn: true })
      expect(await placements(sql, [inA, inB, inC, inD])).toEqual({ [inA]: "A", [inB]: "B", [inC]: "C", [inD]: "D" })

      // B: no date, now. A: a date that passed four days ago, so A could go
      // first though B was called last. C: a date still to come. D: never called.
      await call(sql, inB, "no_date")
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(
        `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, promised_on, called_by, recorded_at, request_id)
         values ($1, $2, 'orange', 'pays_by_date', $3, $4, now() - interval '10 days', $5)`,
        [inA, year, daysAgo(5), ADMISSIONS.id, randomUUID()],
      )
      await call(sql, inC, "pays_by_date", daysAhead(3))

      const admission = async (id: string) =>
        (await sql.query<{ n: string; name: string }>("select admission_number as n, student_name as name from public.leads where id = $1", [id])).rows[0]
      const a = await admission(inA)
      expect(await preview(sql, first, "initial_deposit", 300_000)).toMatchObject({
        case: "orange",
        stream: { label: "A" },
        loser: { lead_id: inA, admission_number: a.n, student_name: a.name },
      })
      // Staff who may not view applicants get the Admission Number only.
      // (What they paid and the call: seat-claim-loser.test.ts.)
      expect((await preview(sql, first, "initial_deposit", 300_000, PAYMENTS_ONLY)).loser).toMatchObject({
        lead_id: inA,
        admission_number: a.n,
        student_name: null,
      })

      // A review that showed no seat move, or another child, is refused.
      expect(await payRefusal(sql, first, "initial_deposit", 300_000)).toBe("seat_outcome_changed")
      expect(await payRefusal(sql, first, "initial_deposit", 300_000, { case: "orange", loser: inB })).toBe("seat_outcome_changed")
      expect(await payRefusal(sql, first, "initial_deposit", 300_000, { case: "over" })).toBe("seat_outcome_changed")

      // The deposit is enough.
      const taken = await pay(sql, first, "initial_deposit", 300_000, { case: "orange", loser: inA }, { staff: PAYMENTS_ONLY })
      expect(taken.seat).toMatchObject({ case: "orange", loser: { lead_id: inA, student_name: null } })
      expect(await placements(sql, [first, inA])).toEqual({ [first]: "A", [inA]: null })
      const streamA = (await sql.query<{ id: string }>("select id from public.streams where enrollment_year = $1 and class_name = $2 and label = 'A'", [year, c]))
        .rows[0].id
      expect(await lostRows(sql, inA)).toEqual([
        {
          lead_id: inA,
          rule: "orange",
          stream_id: streamA,
          stream_label: "A",
          taken_by_lead_id: first,
          taken_by_payment_id: taken.payment_id,
          cleared_cause: null,
        },
      ])
      // A current student who lost their seat holds none and does not wait.
      expect(await holds(sql, year, inA)).toBe(false)
      expect(await waitingIn(sql, inA)).toBeNull()
      expect(await outlook(sql, inA)).toMatchObject({ waiting: false })

      // Then B; C (promised) and D (never called) stay, so the next payer
      // goes over the seats.
      expect(await preview(sql, second, "initial_deposit", 300_000)).toMatchObject({ case: "orange", loser: { lead_id: inB } })
      await pay(sql, second, "initial_deposit", 300_000, { case: "orange", loser: inB })
      expect(await preview(sql, third, "initial_deposit", 300_000)).toMatchObject({ case: "over", stream: { label: "A" }, over_by: 1, loser: null })
      expect(await placements(sql, [inC, inD])).toEqual({ [inC]: "C", [inD]: "D" })
    })
  })

  test("until the day after the first instalment's due date an orange seat never goes; a payment below the deposit never takes one", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const [student] = await currents(sql, year, c, 1)
      await call(sql, student, "no_date")

      // Below the deposit: no seat is empty, so it is refused.
      expect(await payRefusal(sql, payer, "initial_deposit", 100_000)).toBe("needs_new_stream")
      expect(await preview(sql, payer, "initial_deposit", 300_000)).toMatchObject({ case: "orange", loser: { lead_id: student } })

      // Due today: protected until tomorrow.
      await sql.query("update public.fee_schedules set first_due = $2 where enrollment_year = $1", [year, today])
      expect(await preview(sql, payer, "initial_deposit", 300_000)).toMatchObject({ case: "over", loser: null })
    })
  })
})

describe("step 3: over the seats", () => {
  test("the stream with the fewest children that takes the child, ties by stream order, below 50; a payment below the deposit never goes over", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const [boy, girl, late, small] = [await child(year, c, "Boy"), await child(year, c, "Girl"), await child(year, c, "Boy"), await child(year, c, "Boy")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 2)
      await open(sql, year, c, "B", "Boys", 1)
      await open(sql, year, c, "C", "Girls", 1)
      await currents(sql, year, c, 2, { gender: "Girl" })
      await currents(sql, year, c, 1, { gender: "Boy" })
      await currents(sql, year, c, 1, { gender: "Girl" })
      // A: two girls; B: one boy; C: one girl. All full.

      // A boy: B has one child, A two.
      expect(await preview(sql, boy, "initial_deposit", 300_000)).toMatchObject({ case: "over", stream: { label: "B", seats: 1 }, over_by: 1 })
      await pay(sql, boy, "initial_deposit", 300_000, { case: "over" })
      expect(await placements(sql, [boy])).toEqual({ [boy]: "B" })

      // A girl: A and C... C has one child.
      expect(await preview(sql, girl, "full_payment", 2_000_000)).toMatchObject({ case: "over", stream: { label: "C" }, over_by: 1 })
      // A boy now: A and B both have two; A comes first.
      expect(await preview(sql, late, "initial_deposit", 300_000)).toMatchObject({ case: "over", stream: { label: "A" }, over_by: 1 })

      // Below the deposit: no priority, so never over the seats.
      expect(await payRefusal(sql, small, "initial_deposit", 299_999)).toBe("needs_new_stream")
    })
  })

  test("children with a Seat priority waiting in the class are seated over the seats before a newcomer; a waiting child is never refused", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      await currents(sql, year, c, 1)
      // A current student who waits: the one seat is taken.
      const [waiting] = await currents(sql, year, c, 1)
      expect(await placements(sql, [waiting])).toEqual({ [waiting]: null })

      // Their payment would go over the seats; sent with no case it is kept
      // and they go on waiting, as before.
      expect(await preview(sql, waiting, "initial_deposit", 300_000)).toMatchObject({ case: "over", held_seat: true })
      const kept = await pay(sql, waiting, "initial_deposit", 300_000)
      expect(kept.seat).toMatchObject({ case: "waits", held_seat: true })
      expect(await waitingIn(sql, waiting)).toBe(c)

      // The newcomer: the waiting child takes the place over the seats first.
      expect(await preview(sql, payer, "initial_deposit", 300_000)).toMatchObject({ case: "over", stream: { label: "A" }, over_by: 2, seated_first: 1 })
      await pay(sql, payer, "initial_deposit", 300_000, { case: "over" })
      expect(await placements(sql, [waiting, payer])).toEqual({ [waiting]: "A", [payer]: "A" })
    })
  })
})

describe("step 3: who takes the places over the seats", () => {
  test("each place over the seats goes to the stream with the fewest children, the waiting children first", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const newcomer = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 1)
      await open(sql, year, c, "B", "Mixed", 1)
      await currents(sql, year, c, 2, { gender: "Girl" })
      // Two current students who wait, and pay the deposit while waiting.
      const waiting = await currents(sql, year, c, 2, { gender: "Girl" })
      for (const id of waiting) await pay(sql, id, "initial_deposit", 300_000)
      expect(await placements(sql, waiting)).toEqual({ [waiting[0]]: null, [waiting[1]]: null })

      expect(await preview(sql, newcomer, "initial_deposit", 300_000)).toMatchObject({ case: "over", stream: { id: a.id }, over_by: 2, seated_first: 2 })
      await pay(sql, newcomer, "initial_deposit", 300_000, { case: "over" })
      // One waiting child in each stream, then the newcomer in the first.
      const seated = await placements(sql, [...waiting, newcomer])
      expect([seated[waiting[0]], seated[waiting[1]]].sort()).toEqual(["A", "B"])
      expect(seated[newcomer]).toBe("A")

    })
  })

  test("a waiting child with no Boy or girl answer is never seated first in a Boys or Girls stream", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const boy = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Boys", 1)
      await currents(sql, year, c, 1, { gender: "Boy" })
      // No Mixed stream: the child with no answer waits, and pays while waiting.
      const [unanswered] = await currents(sql, year, c, 1, { gender: null })
      expect((await pay(sql, unanswered, "initial_deposit", 300_000)).seat).toMatchObject({ case: "waits" })

      expect(await preview(sql, boy, "initial_deposit", 300_000)).toMatchObject({ case: "over", stream: { label: "A" }, over_by: 1, seated_first: 0 })
      await pay(sql, boy, "initial_deposit", 300_000, { case: "over" })
      expect(await placements(sql, [boy, unanswered])).toEqual({ [boy]: "A", [unanswered]: null })
    })
  })
})

describe("step 4: at 50, only the whole fee", () => {
  // An Enrolled child once the year started: serial/seat-claim-locking.test.ts,
  // which may set a start in the past.
  test("takes the seat of the child who paid the smallest share of their fee, then who paid last; never a padlock or an orange seat", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["FORM 1", "FORM 2", "FORM 3"])
    const payers = [await child(year, c, "Boy"), await child(year, c, "Boy"), await child(year, c, "Boy"), await child(year, c, "Boy"), await child(year, c, "Boy")]
    const [deposit, firstInstalment] = [await child(year, c, "Girl"), await child(year, c, "Girl")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 50)
      const [padlock, boarding, day, early, late] = [
        ...(await currents(sql, year, c, 1)),
        ...(await currents(sql, year, c, 1, { dayOrBoarding: "Boarding" })),
        ...(await currents(sql, year, c, 3)),
      ]
      // The rest have not paid: orange seats nobody called about.
      await currents(sql, year, c, 45)

      // Every seat is an unpaid current student's, nobody called about: not
      // even the whole fee can seat a newcomer yet.
      expect(await outlook(sql, payers[0])).toMatchObject({ blocked: true, no_empty_seat: true })

      const dayFee = await feeOf(sql, day)
      const boardingFee = await feeOf(sql, boarding)
      expect(boardingFee).toBeGreaterThan(dayFee)
      await pay(sql, padlock, "full_payment", dayFee)
      // Boarding pays more shillings but a smaller share of a larger fee.
      await pay(sql, boarding, "initial_deposit", 1_000_000)
      await pay(sql, day, "initial_deposit", 900_000)
      // Equal shares: the one who paid last goes first.
      await pay(sql, early, "initial_deposit", 950_000, null, { paidOn: daysAgo(10) })
      await pay(sql, late, "initial_deposit", 950_000, null, { paidOn: daysAgo(2) })
      expect(1_000_000 / boardingFee).toBeLessThan(900_000 / dayFee)

      // Now the whole fee can take a seat, so Record payment is not blocked.
      expect(await outlook(sql, payers[0])).toMatchObject({ blocked: false, no_empty_seat: true })

      // At 50, a payment short of the whole fee is refused.
      expect(await payRefusal(sql, deposit, "initial_deposit", 300_000)).toBe("needs_new_stream")
      expect(await payRefusal(sql, firstInstalment, "first_instalment", Math.ceil(dayFee * 0.4))).toBe("needs_new_stream")

      for (const [payer, loser] of [[payers[0], boarding], [payers[1], day], [payers[2], late], [payers[3], early]] as const) {
        expect(await preview(sql, payer, "full_payment", dayFee)).toMatchObject({ case: "whole_fee", stream: { label: "A" }, loser: { lead_id: loser } })
        const taken = await pay(sql, payer, "full_payment", dayFee, { case: "whole_fee", loser })
        expect(await placements(sql, [payer, loser])).toEqual({ [payer]: "A", [loser]: null })
        // The child who lost the seat keeps their priority and waits.
        expect(await waitingIn(sql, loser)).toBe(c)
        expect(await lostRows(sql, loser)).toMatchObject([{ rule: "whole_fee", taken_by_lead_id: payer, taken_by_payment_id: taken.payment_id, cleared_cause: null }])
      }

      // Left: the padlock (Full) and the orange seats.
      expect(await payRefusal(sql, payers[4], "full_payment", dayFee)).toBe("needs_new_stream")
      expect(await placements(sql, [padlock])).toEqual({ [padlock]: "A" })
      const { rows } = await sql.query<{ n: number }>(
        "select count(*)::int as n from public.seat_placements p join public.streams s on s.id = p.stream_id where s.enrollment_year = $1 and s.class_name = $2",
        [year, c],
      )
      expect(rows[0].n).toBe(50)
    })
  })

  test("when the children waiting take the last places below 50, the whole fee still takes a seat, and they keep theirs", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 49)
      const students = await currents(sql, year, c, 50)
      const unplaced = await sql.query<{ id: string }>("select lead_id as id from public.seat_placements where lead_id = any ($1) and stream_id is null", [students])
      const waiting = unplaced.rows[0].id
      const loser = students.find((id) => id !== waiting) as string
      // The one waiting pays while waiting; one who sits pays the deposit.
      await pay(sql, waiting, "initial_deposit", 300_000)
      await pay(sql, loser, "initial_deposit", 300_000)

      const fee = await feeOf(sql, payer)
      expect(await preview(sql, payer, "full_payment", fee)).toMatchObject({ case: "whole_fee", seated_first: 1, loser: { lead_id: loser } })
      await pay(sql, payer, "full_payment", fee, { case: "whole_fee", loser })
      expect(await placements(sql, [waiting, loser, payer])).toEqual({ [waiting]: "A", [loser]: null, [payer]: "A" })
      const { rows } = await sql.query<{ n: number }>("select count(*)::int as n from public.seat_placements p join public.streams s on s.id = p.stream_id where s.enrollment_year = $1 and s.class_name = $2", [year, c])
      expect(rows[0].n).toBe(50)
    })
  })

  test("a lost seat taken by the whole fee is cleared when the child stops holding a seat; a current student who lost one pays like any late payer", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const payer = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const [student] = await currents(sql, year, c, 1)
      await call(sql, student, "no_date")
      await pay(sql, payer, "initial_deposit", 300_000, { case: "orange", loser: student })

      // Like any late payer: over the seats only once staff saw that case.
      expect(await outlook(sql, student)).toMatchObject({ waiting: false, blocked: false, no_empty_seat: true })
      expect(await preview(sql, student, "initial_deposit", 300_000)).toMatchObject({ case: "over", held_seat: false })
      expect(await payRefusal(sql, student, "initial_deposit", 300_000)).toBe("seat_outcome_changed")
      expect(await payRefusal(sql, student, "initial_deposit", 100_000)).toBe("needs_new_stream")
      const back = await pay(sql, student, "initial_deposit", 300_000, { case: "over" })
      expect(back.seat).toMatchObject({ case: "over", over_by: 1 })
      expect(await lostRows(sql, student)).toMatchObject([{ rule: "orange", cleared_cause: "placed" }])

      // Placed again by paying, then the payment is voided: no free seat
      // comes back with it.
      await as(sql, ACCOUNTANT)
      await sql.query("select public.adjust_school_fee_payment($1, 'Duplicate entry', true, null, null, null, null, $2)", [back.payment_id, randomUUID()])
      await flushSeats(sql)
      expect(await placements(sql, [student])).toEqual({ [student]: null })
      expect(await holds(sql, year, student)).toBe(false)

      // A whole-fee loser whose payment is voided no longer holds a seat:
      // they stop waiting and leave Lost seats (decision 12). The payer is
      // made one by hand here: losing to the whole fee needs 50 in a stream.
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(
        `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
         select $1, $2, $3, null, 'A', 'Mixed', $4, p.id, 'whole_fee' from public.school_fee_payments p where p.lead_id = $4 limit 1`,
        [payer, year, c, student],
      )
      await sql.query("update public.seat_placements set stream_id = null, waiting_since = now(), waiting_xid = '1', waiting_year = $2, waiting_class = $3 where lead_id = $1", [
        payer, year, c,
      ])
      await as(sql, ACCOUNTANT)
      const payerPayment = await sql.query<{ id: string }>("select id from public.school_fee_payments where lead_id = $1", [payer])
      await sql.query("select public.adjust_school_fee_payment($1, 'Duplicate entry', true, null, null, null, null, $2)", [
        payerPayment.rows[0].id, randomUUID(),
      ])
      await flushSeats(sql)
      expect(await lostRows(sql, payer)).toMatchObject([{ rule: "whole_fee", cleared_cause: "no_priority" }])
      expect(await waitingIn(sql, payer)).toBeNull()
    })
  })
})

describe("a current student who lost their seat", () => {
  test("whose whole-fee lost seat is cleared for want of a priority gets no free seat back, even when a seat frees; moved to another class, they start clean, and moved back they do not", async () => {
    const { year, classes: [c, other] } = await yearAndClasses(2)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const stream = await open(sql, year, c, "A", "Mixed", 1)
      const [taker] = await currents(sql, year, c, 1)
      const [student] = await currents(sql, year, c, 1)
      // They wait, and pay the deposit while waiting.
      await pay(sql, student, "initial_deposit", 300_000)
      expect(await waitingIn(sql, student)).toBe(c)

      // They lose their seat to the whole fee: made by hand here, as losing
      // one needs 50 in a stream. They keep their priority and wait.
      await sql.query("select public.set_audit_actor('system')")
      const paid = await sql.query<{ id: string }>("select id from public.school_fee_payments where lead_id = $1", [student])
      await sql.query(
        `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
         values ($1, $2, $3, $4, 'A', 'Mixed', $5, $6, 'whole_fee')`,
        [student, year, c, stream.id, taker, paid.rows[0].id],
      )

      // The deposit is voided: no priority, so off Lost seats and no longer waiting.
      await as(sql, ACCOUNTANT)
      await sql.query("select public.adjust_school_fee_payment($1, 'Duplicate entry', true, null, null, null, null, $2)", [paid.rows[0].id, randomUUID()])
      await flushSeats(sql)
      expect(await lostRows(sql, student)).toMatchObject([{ rule: "whole_fee", cleared_cause: "no_priority" }])
      expect(await waitingIn(sql, student)).toBeNull()

      // Not a current student's free seat again: a seat frees and stays
      // empty for them; they come back only by paying.
      expect(await holds(sql, year, student)).toBe(false)
      await named(sql)
      await sql.query("select public.edit_stream($1, 'A', 2)", [stream.id])
      await flushSeats(sql)
      expect(await placements(sql, [student])).toEqual({ [student]: null })
      expect(await outlook(sql, student)).toMatchObject({ waiting: false })
      expect(await preview(sql, student, "initial_deposit", 300_000)).toMatchObject({ case: "empty", held_seat: false })

      // Moved to another class with room: a current student's free seat
      // there, ranked first, as for any current student.
      await named(sql)
      await open(sql, year, other, "A", "Mixed", 1)
      await asOwner(sql)
      await sql.query("select set_config('app.current_student_path', 'move', true)")
      await sql.query("update public.leads set class_name = $2 where id = $1", [student, other])
      await sql.query("select set_config('app.current_student_path', '', true)")
      await flushSeats(sql)
      expect(await holds(sql, year, student)).toBe(true)
      expect(await placements(sql, [student])).toEqual({ [student]: "A" })
      expect(await lostRows(sql, student)).toMatchObject([{ rule: "whole_fee", cleared_cause: "no_priority" }])

      // Moved back to the class where they lost it: lost there again, so no
      // free seat, though the stream has room.
      await sql.query("select set_config('app.current_student_path', 'move', true)")
      await sql.query("update public.leads set class_name = $2 where id = $1", [student, c])
      await sql.query("select set_config('app.current_student_path', '', true)")
      await flushSeats(sql)
      expect(await holds(sql, year, student)).toBe(false)
      expect(await placements(sql, [student])).toEqual({ [student]: null })
    })
  })
})

describe("who records", () => {
  test("only staff who record payments preview or record one; a payment the review saw as an empty seat is refused once it would go over", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const [first, second] = [await child(year, c, "Boy"), await child(year, c, "Boy")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      for (const staff of [ADMISSIONS]) {
        await as(sql, staff)
        expect(await refusal(sql, "select public.preview_school_fee_payment($1, 'initial_deposit', 300000, $2)", [first, today])).toBe("not_permitted")
        expect(await refusal(sql, RECORD, [first, "initial_deposit", 300_000, today, randomUUID(), "empty", null])).toBe("not_permitted")
      }
      await asOwner(sql)
      expect(await preview(sql, second, "initial_deposit", 300_000)).toMatchObject({ case: "empty" })
      await pay(sql, first, "initial_deposit", 300_000)
      expect(await payRefusal(sql, second, "initial_deposit", 300_000, { case: "empty" })).toBe("seat_outcome_changed")
    })
  })
})
