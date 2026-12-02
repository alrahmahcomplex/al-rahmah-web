import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, daysAgo, named, open, placements, refusal, streamYears, today } from "../support/streams"

// Who keeps a seat, the seat reads (#590, slice C1d): stream_seats marks the
// children over the seats and gives an orange seat's call; year_streams and
// year_seat_figures count the children over the seats; a waiting child who
// lost a seat is marked. Every name is made up. Each test works inside its
// own rolled-back transaction: the new students are committed with no
// payment, so they hold no seat outside it. The test years' first
// instalment was due on 2026-11-01, so an orange seat is past protection.

const yearAndClasses = streamYears()
const DAY = 24 * 60 * 60 * 1000
const daysAhead = (n: number) => tanzaniaToday(new Date(Date.now() + n * DAY))

// Views seats and applicants' payments, without leads.view: no names.
let PAYMENTS_VIEW: FixtureStaff
let LEADS_VIEW: FixtureStaff
beforeAll(async () => {
  PAYMENTS_VIEW = await createThrowawayStaff(["payments.view"])
  LEADS_VIEW = await createThrowawayStaff(["leads.view"])
})

async function as(sql: Client, staff: { id: string }) {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
}

const RECORD = "select public.record_school_fee_payment($1, $2, $3, $4, $5, $6, $7) as r"

/** Records a deposit with the case the review shows; throws on a refusal. */
async function deposit(sql: Client, leadId: string, expected: { case: string; loser?: string } | null, paidOn = today): Promise<string> {
  await as(sql, ACCOUNTANT)
  try {
    const { rows } = await sql.query<{ r: { payment_id: string } }>(RECORD, [
      leadId, "initial_deposit", 300_000, paidOn, randomUUID(), expected?.case ?? null, expected?.loser ?? null,
    ])
    return rows[0].r.payment_id
  } finally {
    await asOwner(sql)
  }
}

async function call(sql: Client, leadId: string, outcome: string, promisedOn: string | null = null) {
  await as(sql, ADMISSIONS)
  try {
    await sql.query("select public.record_seat_call($1, 'orange', $2, $3, null, $4)", [leadId, outcome, promisedOn, randomUUID()])
  } finally {
    await asOwner(sql)
  }
}

/** Sets when a child was placed, as a commit some hours ago would have. */
async function placedHoursAgo(sql: Client, leadId: string, hours: number) {
  await sql.query("update public.seat_placements set changed_at = now() - make_interval(hours => $2) where lead_id = $1", [leadId, hours])
}

type Seat = {
  seat: number
  lead_id: string
  student_name: string | null
  kind: string
  current_student: boolean
  over: boolean
  call_state: string | null
  promised_on: string | null
  parent_name: string | null
  parent_phone: string | null
  on_follow_ups: boolean
}

async function seats(sql: Client, streamId: string, staff: { id: string } = MANAGER): Promise<Seat[]> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<Seat>(
      "select seat, lead_id, student_name, kind, current_student, over, call_state, promised_on::text, parent_name, parent_phone, on_follow_ups from public.stream_seats($1) order by seat",
      [streamId],
    )
    return rows
  } finally {
    await asOwner(sql)
  }
}

type YearStream = { id: string; label: string; seats: number; placed: number; over: number }
type Waiting = { lead_id: string; student_name: string | null; lost: boolean }
type YearClass = { class_name: string; streams: YearStream[]; waiting: Waiting[] }

async function yearStreams(sql: Client, year: number, className: string, staff: { id: string } = MANAGER): Promise<YearClass> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ y: { classes: YearClass[] } }>("select public.year_streams($1) as y", [year])
    return rows[0].y.classes.find((c) => c.class_name === className)!
  } finally {
    await asOwner(sql)
  }
}

type FigureStream = { label: string; seats: number; deposit: number; occupied: number; free: number; over: number }
type FigureClass = { class_name: string; streams: FigureStream[]; deposit: number; occupied: number; over: number }

async function figures(sql: Client, year: number, className: string, staff: { id: string } = MANAGER): Promise<FigureClass> {
  await as(sql, staff)
  try {
    const { rows } = await sql.query<{ f: { classes: FigureClass[] } }>("select public.year_seat_figures($1) as f", [year])
    return rows[0].f.classes.find((c) => c.class_name === className)!
  } finally {
    await asOwner(sql)
  }
}

describe("stream_seats", () => {
  test("orders new students by when they were placed, marks the seats over the stream's seats, and sorts a current student placed again with the new students", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const [first, late] = [await child(year, c, "Girl"), await child(year, c, "Boy")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 2)
      const lost = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await flushSeats(sql)
      const stays = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      await flushSeats(sql)
      expect(await placements(sql, [lost, stays])).toEqual({ [lost]: "A", [stays]: "A" })

      // The parent of `lost` gave no date: the first payer takes that seat.
      await call(sql, lost, "no_date")
      await deposit(sql, first, { case: "orange", loser: lost })
      // `stays` was never called and keeps the seat; the next payer goes
      // over the seats, though booked five days earlier.
      await deposit(sql, late, { case: "over" }, daysAgo(5))
      // `lost` pays and goes over the seats too, like any late payer.
      await deposit(sql, lost, { case: "over" })
      expect(await placements(sql, [first, late, lost, stays])).toEqual({ [first]: "A", [late]: "A", [lost]: "A", [stays]: "A" })

      // One transaction places them all at once here; set the times three
      // commits would have given.
      await placedHoursAgo(sql, first, 3)
      await placedHoursAgo(sql, lost, 2)
      await placedHoursAgo(sql, late, 1)

      expect((await seats(sql, a.id)).map((s) => [s.seat, s.lead_id, s.kind, s.current_student, s.over])).toEqual([
        [1, stays, "occupied", true, false],
        [2, first, "booked", false, false],
        [3, lost, "booked", true, true],
        [4, late, "booked", false, true],
      ])
    })
  })

  test("gives each orange seat its call: not called, a date still to come, no date, or a date missed; no other seat has one", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const paid = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 5)
      // The first has a parent on file, whom Record the call names.
      await asOwner(sql)
      const parentPhone = `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
      const contact = (
        await sql.query<{ id: string; phone: string }>(
          "insert into public.guardian_contacts (full_name, phone, origin) values ('SEAT READS PARENT', public.normalize_phone($1), 'front_desk') returning id, phone",
          [parentPhone],
        )
      ).rows[0]
      const ids: string[] = []
      for (let i = 0; i < 4; i++) {
        ids.push(await addCurrentStudent(sql, year, c, i === 0 ? { contactId: contact.id } : {}))
        await flushSeats(sql)
      }
      const [notCalled, promised, noDate, missed] = ids
      await deposit(sql, paid, { case: "empty" })
      const ahead = daysAhead(4)
      await call(sql, promised, "pays_by_date", ahead)
      await call(sql, noDate, "no_date")
      // A date that passed five days ago, recorded ten days ago.
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(
        `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, promised_on, called_by, recorded_at, request_id)
         values ($1, $2, 'orange', 'pays_by_date', $3, $4, now() - interval '10 days', $5)`,
        [missed, year, daysAgo(5), ADMISSIONS.id, randomUUID()],
      )

      const expected = {
        [notCalled]: ["not_called", null],
        [promised]: ["promised", ahead],
        [noDate]: ["can_go", null],
        [missed]: ["can_go", daysAgo(5)],
        [paid]: [null, null],
      }
      const byLead = (rows: Seat[]) => Object.fromEntries(rows.map((s) => [s.lead_id, [s.call_state, s.promised_on]]))
      const manager = await seats(sql, a.id)
      expect(byLead(manager)).toEqual(expected)
      // The parent on file, for an orange seat only.
      const parents = (rows: Seat[]) => Object.fromEntries(rows.map((s) => [s.lead_id, [s.parent_name, s.parent_phone]]))
      expect(parents(manager)).toEqual({
        [notCalled]: ["SEAT READS PARENT", contact.phone],
        [promised]: [null, null],
        [noDate]: [null, null],
        [missed]: [null, null],
        [paid]: [null, null],
      })
      // The stream is full, so every orange seat is on Follow-ups' Orange seats.
      expect(Object.fromEntries(manager.map((s) => [s.lead_id, s.on_follow_ups]))).toEqual({
        [notCalled]: true,
        [promised]: true,
        [noDate]: true,
        [missed]: true,
        [paid]: false,
      })
      // Staff who view payments only see the calls too, never a name or a parent.
      const shown = await seats(sql, a.id, PAYMENTS_VIEW)
      expect(byLead(shown)).toEqual(expected)
      expect(shown.every((s) => s.student_name === null && s.parent_name === null && s.parent_phone === null)).toBe(true)
    })
  })

  test("puts an orange seat on Follow-ups only when its side of the class has no empty seat, as seat_call_queue does", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const girls = await open(sql, year, c, "A", "Girls", 1)
      const boys = await open(sql, year, c, "B", "Boys", 2)
      const girl = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      const boy = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await flushSeats(sql)
      expect(await placements(sql, [girl, boy])).toEqual({ [girl]: "A", [boy]: "B" })
      // No date for either: both can go, but only the girls' side is full.
      await call(sql, girl, "no_date")
      await call(sql, boy, "no_date")

      const onList = async (streamId: string) =>
        Object.fromEntries((await seats(sql, streamId)).map((s) => [s.lead_id, [s.call_state, s.on_follow_ups]]))
      expect(await onList(girls.id)).toEqual({ [girl]: ["can_go", true] })
      expect(await onList(boys.id)).toEqual({ [boy]: ["can_go", false] })

      await as(sql, MANAGER)
      const { rows } = await sql.query<{ q: { orange: { lead_id: string }[] } }>("select public.seat_call_queue() as q")
      await asOwner(sql)
      const listed = rows[0].q.orange.map((row) => row.lead_id)
      expect(listed).toContain(girl)
      expect(listed).not.toContain(boy)
    })
  })

  test("refuses staff who may not view payments, and anyone signed out", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 1)
      await as(sql, LEADS_VIEW)
      expect(await refusal(sql, "select * from public.stream_seats($1)", [a.id])).toBe("not_permitted")
      await asOwner(sql)
      await sql.query("set local role anon")
      expect(await refusal(sql, "select * from public.stream_seats($1)", [a.id])).toMatch(/not_permitted|permission denied/)
    })
  })
})

describe("year_streams and year_seat_figures", () => {
  test("count the children over each stream's seats, by stream and by class; a full stream has no empty seat, never fewer", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const over = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      await open(sql, year, c, "B", "Boys", 2)
      await addCurrentStudent(sql, year, c, { gender: "Girl" })
      await flushSeats(sql)
      // No orange seat can go (never called), and B takes boys only.
      await deposit(sql, over, { case: "over" })
      expect(await placements(sql, [over])).toEqual({ [over]: "A" })

      for (const staff of [MANAGER, PAYMENTS_VIEW]) {
        const streams = (await yearStreams(sql, year, c, staff)).streams
        expect(streams.map((s) => [s.label, s.seats, s.placed, s.over])).toEqual([
          ["A", 1, 2, 1],
          ["B", 2, 0, 0],
        ])
        const counted = await figures(sql, year, c, staff)
        expect(counted.streams.map((s) => [s.label, s.seats, s.deposit, s.occupied, s.free, s.over])).toEqual([
          ["A", 1, 1, 1, 0, 1],
          ["B", 2, 0, 0, 2, 0],
        ])
        expect([counted.deposit, counted.occupied, counted.over]).toEqual([1, 1, 1])
      }
    })
  })

  test("mark a waiting child who lost a seat, for staff who view payments too, with no name for them", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const [seated, waits, other] = [await child(year, c, "Girl"), await child(year, c, "Girl"), await child(year, c, "Girl")]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      // Paid before the class had streams: all three wait for the one seat.
      const paidBy = await deposit(sql, seated, null, daysAgo(3))
      await deposit(sql, waits, null, daysAgo(2))
      await deposit(sql, other, null, daysAgo(1))
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 1)
      expect(await placements(sql, [seated, waits, other])).toEqual({ [seated]: "A", [waits]: null, [other]: null })

      // `waits` lost a seat to the whole fee (as C1b's claim records it).
      await asOwner(sql)
      await sql.query("select public.set_audit_actor('system')")
      await sql.query(
        `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
         values ($1, $2, $3, $4, 'A', 'Mixed', $5, $6, 'whole_fee')`,
        [waits, year, c, a.id, seated, paidBy],
      )

      const manager = (await yearStreams(sql, year, c)).waiting
      expect(manager.map((w) => [w.lead_id, w.lost])).toEqual([
        [waits, true],
        [other, false],
      ])
      expect(manager.every((w) => w.student_name !== null)).toBe(true)
      const paymentsOnly = (await yearStreams(sql, year, c, PAYMENTS_VIEW)).waiting
      expect(paymentsOnly.map((w) => [w.lead_id, w.lost, w.student_name])).toEqual([
        [waits, true, null],
        [other, false, null],
      ])
    })
  })

  test("refuse staff who may not view payments", async () => {
    const { year } = await yearAndClasses(1)
    await inRolledBackTransaction(async (sql) => {
      await as(sql, LEADS_VIEW)
      expect(await refusal(sql, "select public.year_streams($1)", [year])).toBe("not_permitted")
      expect(await refusal(sql, "select public.year_seat_figures($1)", [year])).toBe("not_permitted")
    })
  })
})
