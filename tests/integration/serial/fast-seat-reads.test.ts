import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { addCurrentStudent, flushSeats } from "../../support/current-students"
import { actAsStaff, anonClient, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../../support/db"
import { ACCOUNTANT, DEACTIVATED, MANAGER, SEEDED_AGENT, type FixtureStaff } from "../../support/fixtures"
import { installSeatReadsBefore } from "../../support/seat-reads-before"
import { asOwner, child, daysAgo, named, open, placements, streamYears } from "../../support/streams"

// Faster seat reads (20270225100100): year_streams, year_seat_figures,
// stream_seats, orange_seats, seat_holders and class_seat_holders give the
// answers they gave before, on the same rows, and year_streams and
// year_seat_figures answer a whole school's year well inside the statement
// timeout a signed-in session has. The old bodies are made again in pg_temp
// from the merged migrations (tests/support/seat-reads-before.ts) and
// compared with the new ones in the same transaction.
//
// Serial (vitest.config.ts): the large year holds well over a thousand
// leads and their Admission Numbers open, which block any lead another file
// creates that draws one of them (#438). Every name is made up.

const yearAndClasses = streamYears()

let PAYMENTS_VIEW: FixtureStaff
let LEADS_VIEW: FixtureStaff
let HEAD: FixtureStaff
let NO_SCHOOL: FixtureStaff
beforeAll(async () => {
  PAYMENTS_VIEW = await createThrowawayStaff(["payments.view"])
  NO_SCHOOL = await createThrowawayStaff(["payments.view"], { noSchool: true })
  LEADS_VIEW = await createThrowawayStaff(["leads.view"])
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
})

const RECORD = "select public.record_school_fee_payment($1, $2, $3, $4, $5, $6, $7) as r"

/** Records a payment through the Accountant; returns its id. No stream is open in the class yet, so no seat moves. */
async function pay(sql: Client, leadId: string, type: string, amount: number, paidOn: string): Promise<string> {
  await asOwner(sql)
  await actAsStaff(sql, ACCOUNTANT.id)
  const { rows } = await sql.query<{ r: { payment_id: string } }>(RECORD, [leadId, type, amount, paidOn, randomUUID(), null, null])
  await asOwner(sql)
  return rows[0].r.payment_id
}

/** Writes a payment row as it stands, past the checks that need a discount or a ticked programme. Owner only. */
async function plantPayment(sql: Client, leadId: string, type: string, amount: number | null): Promise<string> {
  await sql.query("set local session_replication_role = replica")
  const { rows } = await sql.query<{ id: string }>(
    "insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by, request_id) values ($1, $2, $3, $4, $5, $6) returning id",
    [leadId, type, amount, daysAgo(1), ACCOUNTANT.id, randomUUID()],
  )
  await sql.query("set local session_replication_role = origin")
  return rows[0].id
}

async function plantLostSeat(sql: Client, leadId: string, year: number, className: string, takerId: string, takerPayment: string, cleared: boolean) {
  await sql.query("select public.set_audit_actor('system')")
  await sql.query(
    `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
     values ($1, $2, $3, null, 'A', 'Mixed', $4, $5, 'whole_fee')`,
    [leadId, year, className, takerId, takerPayment],
  )
  if (cleared) await sql.query("select public.clear_lost_seat($1, 'no_priority')", [leadId])
}

type Reads = Record<string, unknown>

// Every read the migration changed, through the copies (`pg_temp`) or the
// new functions (`public`), for `staff`, as the database owner with the
// staff member's claims. Rows come in a fixed order so the two compare.
async function reads(sql: Client, schema: "pg_temp" | "public", year: number, staff: { id: string }): Promise<Reads> {
  await asOwner(sql)
  await actAsStaff(sql, staff.id)
  await sql.query("reset role")
  const one = async (query: string, params: unknown[]) => (await sql.query(query, params)).rows
  const streams = (await one("select id from public.streams where enrollment_year = $1 order by class_name, position", [year])).map(
    (r) => (r as { id: string }).id,
  )
  const classes = (await one("select distinct class_name from public.leads where enrollment_year = $1 order by 1", [year])).map(
    (r) => (r as { class_name: string }).class_name,
  )
  const out: Reads = {
    year_streams: (await one(`select ${schema}.year_streams($1) as v`, [year]))[0],
    year_seat_figures: (await one(`select ${schema}.year_seat_figures($1) as v`, [year]))[0],
    seat_holders: await one(`select * from ${schema}.seat_holders($1) order by lead_id`, [year]),
    orange_seats: await one(`select * from ${schema}.orange_seats($1, null) order by lead_id`, [year]),
  }
  for (const id of streams) out[`stream_seats ${id}`] = await one(`select * from ${schema}.stream_seats($1) order by seat`, [id])
  for (const c of classes) {
    out[`class_seat_holders ${c}`] = await one(`select * from ${schema}.class_seat_holders($1, $2) order by place`, [year, c])
    out[`free_seats_after_waiting ${c}`] = (
      await one(`select ${schema}.free_seats_after_waiting($1, $2, null, false) as v`, [year, c])
    )[0]
  }
  for (const lead of (await one("select lead_id from public.seat_placements p join public.streams s on s.id = p.stream_id where s.enrollment_year = $1 order by 1", [year])).slice(0, 20)) {
    const id = (lead as { lead_id: string }).lead_id
    out[`orange_seats ${id}`] = await one(`select * from ${schema}.orange_seats($1, $2)`, [year, id])
  }
  return out
}

async function expectSameReads(sql: Client, year: number, staff: { id: string }) {
  const before = await reads(sql, "pg_temp", year, staff)
  const after = await reads(sql, "public", year, staff)
  expect(Object.keys(after)).toEqual(Object.keys(before))
  for (const key of Object.keys(before)) expect(after[key], key).toEqual(before[key])
}

type Waiting = { lead_id: string; student_name: string | null; priority: string | null; lost: boolean; current_student: boolean }
type YearClass = { class_name: string; free_for_boy: boolean; free_for_girl: boolean; free_for_any: boolean; waiting: Waiting[] }

describe("the faster seat reads", () => {
  test("give the answers the old ones gave: unpaid applicants and current students, Pre-Form One and Fee waived payments, lost seats open and cleared, waiting children, a stream over its seats, and free seats with and without children waiting", async () => {
    const { year, classes: [c, girlsOnly, noStreams, partlyFree] } = await yearAndClasses(4, ["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
    // Applicants, committed with no payment: they hold no seat outside this test's transaction.
    const [boy1, girl1, boy2, girl2, unpaidBoy, unpaidGirl, waivedOnly, noStreamsPaid] = [
      await child(year, c, "Boy"),
      await child(year, c, "Girl"),
      await child(year, c, "Boy"),
      await child(year, c, "Girl"),
      await child(year, c, "Boy"),
      await child(year, c, "Girl"),
      await child(year, c, "Girl"),
      await child(year, noStreams, "Boy"),
    ]
    const [boyPlaced, lagBoy, girlWaits] = [await child(year, partlyFree, "Boy"), await child(year, partlyFree, "Boy"), await child(year, partlyFree, "Girl")]

    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await installSeatReadsBefore(sql)

      const unpaidCurrent = await addCurrentStudent(sql, year, c, { gender: "Boy", label: "A" })
      const paidCurrent = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      const preFormOneOnly = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      const waivedCurrent = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      const lostOpen = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      const lostCleared = await addCurrentStudent(sql, year, c, { gender: "Girl" })
      const girlsCurrent = await addCurrentStudent(sql, year, girlsOnly, { gender: "Girl" })
      await flushSeats(sql)

      // Payments before the class has a stream, oldest first.
      const boy1Payment = await pay(sql, boy1, "initial_deposit", 300_000, daysAgo(6))
      await pay(sql, girl1, "initial_deposit", 300_000, daysAgo(5))
      await pay(sql, boy2, "initial_deposit", 300_000, daysAgo(4))
      await pay(sql, girl2, "first_instalment", 900_000, daysAgo(3))
      await pay(sql, paidCurrent, "initial_deposit", 300_000, daysAgo(2))
      await pay(sql, lostOpen, "initial_deposit", 300_000, daysAgo(2))
      await pay(sql, noStreamsPaid, "initial_deposit", 300_000, daysAgo(2))
      await pay(sql, boyPlaced, "initial_deposit", 300_000, daysAgo(3))
      await pay(sql, girlWaits, "initial_deposit", 300_000, daysAgo(2))
      await plantPayment(sql, preFormOneOnly, "pre_form_one_fee", 450_000)
      await plantPayment(sql, waivedCurrent, "fee_waived", null)
      await plantPayment(sql, waivedOnly, "fee_waived", null)
      await plantLostSeat(sql, lostOpen, year, c, boy1, boy1Payment, false)
      await plantLostSeat(sql, lostCleared, year, c, boy1, boy1Payment, true)

      // Two streams in the class and a Girls stream next door, where nobody waits.
      await named(sql)
      const a = await open(sql, year, c, "A", "Mixed", 3)
      await open(sql, year, c, "B", "Boys", 1)
      await open(sql, year, girlsOnly, "G", "Girls", 2)
      // A Boys stream with a seat left that a boy waits for, his payment
      // not yet seen by the seat sync, and a girl it cannot take.
      await open(sql, year, partlyFree, "P", "Boys", 2)
      await asOwner(sql)
      await plantPayment(sql, lagBoy, "initial_deposit", 300_000)
      expect(await placements(sql, [boyPlaced, lagBoy, girlWaits])).toEqual({ [boyPlaced]: "P", [lagBoy]: null, [girlWaits]: null })
      // A waiting child put in A by hand: A holds one over its seats.
      const waitingNow = Object.entries(await placements(sql, [boy1, girl1, boy2, girl2])).filter(([, label]) => label === null)
      expect(waitingNow.length).toBeGreaterThan(1)
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.seat_placements set stream_id = $2, waiting_since = null, waiting_xid = null, waiting_year = null, waiting_class = null where lead_id = $1", [waitingNow[0][0], a.id])
      await sql.query("set local session_replication_role = origin")

      await expectSameReads(sql, year, MANAGER)
      await expectSameReads(sql, year, PAYMENTS_VIEW)

      // And what those answers say.
      await asOwner(sql)
      await actAsStaff(sql, MANAGER.id)
      const streams = (await sql.query<{ y: { classes: YearClass[] } }>("select public.year_streams($1) as y", [year])).rows[0].y.classes
      // seat_holders is internal: the owner reads it.
      await asOwner(sql)
      const holders = (await sql.query<{ lead_id: string; priority: string | null }>("select lead_id, priority from public.seat_holders($1)", [year])).rows
      const held = new Map(holders.map((h) => [h.lead_id, h.priority]))
      expect(held.has(unpaidBoy) || held.has(unpaidGirl) || held.has(waivedOnly)).toBe(false)
      expect(held.has(lostCleared)).toBe(false)
      expect(held.get(unpaidCurrent)).toBeNull()
      expect(held.get(preFormOneOnly)).toBeNull()
      expect(held.get(waivedCurrent)).toBeNull()
      expect(held.get(paidCurrent)).toBe("Deposit")
      expect(held.get(lostOpen)).toBe("Deposit")
      expect(held.get(noStreamsPaid)).toBe("Deposit")
      expect(held.has(girlsCurrent)).toBe(true)

      const inC = streams.find((s) => s.class_name === c)!
      expect(inC.waiting.find((w) => w.lead_id === lostOpen)).toMatchObject({ lost: true, current_student: true, priority: "Deposit" })
      expect(inC.waiting.length).toBeGreaterThan(0)
      expect(streams.find((s) => s.class_name === girlsOnly)).toMatchObject({ free_for_boy: false, free_for_girl: true, free_for_any: true, waiting: [] })
      expect(streams.some((s) => s.class_name === noStreams)).toBe(false)
      // The waiting boy takes the seat left: nothing is free once he does.
      const inPartlyFree = streams.find((s) => s.class_name === partlyFree)!
      expect(inPartlyFree).toMatchObject({ free_for_boy: false, free_for_girl: false, free_for_any: false })
      expect(inPartlyFree.waiting.map((w) => w.lead_id).toSorted()).toEqual([lagBoy, girlWaits].toSorted())
    })
  })

  test("show a role that sees no school no class and no name", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
    const waits = await child(year, c, "Girl")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await flushSeats(sql)
      await pay(sql, waits, "initial_deposit", 300_000, daysAgo(1))
      await named(sql)
      await open(sql, year, c, "A", "Boys", 1)
      await asOwner(sql)
      await actAsStaff(sql, NO_SCHOOL.id)
      const y = (await sql.query<{ y: { classes: YearClass[]; requests: unknown[] } }>("select public.year_streams($1) as y", [year])).rows[0].y
      expect([y.classes, y.requests]).toEqual([[], []])
    })
  })

  test("refuse anyone who may not view payments", async () => {
    const forbidden = [
      ["staff with leads.view alone", await signedIn(LEADS_VIEW)],
      ["deactivated staff", await signedIn(DEACTIVATED)],
      ["a Marketing Agent", await signedIn(SEEDED_AGENT)],
    ] as const
    for (const [who, client] of forbidden) {
      for (const [fn, args] of [
        ["year_streams", { schedule_year: 2027 }],
        ["year_seat_figures", { schedule_year: 2027 }],
        ["stream_seats", { stream_id: randomUUID() }],
      ] as const) {
        const { error } = await client.rpc(fn, args)
        expect(error?.message, `${who}: ${fn}`).toBe("not_permitted")
      }
    }
    for (const [fn, args] of [
      ["year_streams", { schedule_year: 2027 }],
      ["year_seat_figures", { schedule_year: 2027 }],
      ["stream_seats", { stream_id: randomUUID() }],
    ] as const) {
      const { error } = await anonClient().rpc(fn, args)
      expect(error?.code, `anon: ${fn}`).toBe("42501")
    }
  })

  test("answer a whole school's year inside the statement timeout, as before", { timeout: 300_000 }, async () => {
    const { year, classes } = await yearAndClasses(5, ["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
    expect(classes).toEqual(["STD 3", "STD 4", "STD 5", "STD 6", "STD 7"])
    const run = randomUUID().slice(0, 6).toUpperCase()
    const phoneBase = 10_000_000 + (Number.parseInt(run, 16) % 80_000_000)
    // 1000 current students, 200 a class, as the import makes them.
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      sheet_row: i + 2,
      class: ["STD 2", "STD 3", "STD 4", "STD 5", "STD 6"][i % 5],
      stream: i % 2 === 0 ? "A" : "B",
      first_name: `Mwanafunzi${i}`,
      middle_name: "Wa",
      last_name: `Kasi${run}`,
      gender: i % 3 === 0 ? "Girl" : "Boy",
      day_or_boarding: "",
      parent_name: i % 6 < 2 ? `Mzazi Namba ${Math.floor(i / 6)}` : null,
      parent_phone: i % 6 < 2 ? `07${String(phoneBase + Math.floor(i / 6)).padStart(8, "0")}` : null,
    }))

    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      // Four streams of 40 a class: 160 current students sit, 40 wait.
      for (const c of classes) for (const label of ["A", "B", "C", "D"]) await open(sql, year, c, label, "Mixed", 40)
      await asOwner(sql)
      await actAsStaff(sql, HEAD.id)
      const checked = (await sql.query<{ c: { rows: { sheet_row: number; verdict: unknown }[] } }>(
        "select public.check_current_student_import($1, $2::jsonb) as c",
        [year, JSON.stringify(rows)],
      )).rows[0].c
      const expected = new Map(checked.rows.map((r) => [r.sheet_row, r.verdict]))
      const confirmed = (await sql.query<{ c: { outcome: string } }>(
        "select public.confirm_current_student_import($1, 'kasi.xlsx', 1000, $2::jsonb) as c",
        [year, JSON.stringify(rows.map((r) => ({ ...r, expected: expected.get(r.sheet_row) })))],
      )).rows[0].c
      expect(confirmed.outcome).toBe("imported")

      // 600 applicants on one family's contact, unpaid, and 60 of them with
      // a deposit, waiting: written as rows, past the triggers that would
      // place or price them, since the reads only read them.
      await asOwner(sql)
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("set local session_replication_role = replica")
      const contact = (await sql.query<{ id: string }>(
        "insert into public.guardian_contacts (full_name, phone, origin) values ('MZAZI WA KASI', public.normalize_phone($1), 'front_desk') returning id",
        [`07${String(phoneBase + 500_000).padStart(8, "0")}`],
      )).rows[0].id
      const applicants = (await sql.query<{ id: string }>(
        `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, gender, status,
                                   visit_date, guardian_contact_id, custodian_relationship)
         select n.number, 'APPLICANT ' || g || ' ${run}', ($2::text[])[1 + g % 5]::public.lead_class, $1, 'Day',
                case when g % 2 = 0 then 'Boy' else 'Girl' end::public.student_gender, 'Interviewed', current_date, $3, 'Mother'
         from generate_series(0, 599) g
         cross join lateral (
             select 'ADMSN-' || lpad(x::text, 5, '0') as number
             from generate_series(0, 99999) x
             where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(x::text, 5, '0'))
             offset g limit 1
         ) n
         returning id`,
        [year, classes, contact],
      )).rows.map((r) => r.id)
      expect(applicants).toHaveLength(600)
      await sql.query(
        `insert into public.school_fee_payments (lead_id, payment_type, amount, paid_on, recorded_by, request_id)
         select id, 'initial_deposit', 300000, current_date - (row_number() over ())::integer, $2, gen_random_uuid()
         from unnest($1::uuid[]) id`,
        [applicants.slice(0, 60), ACCOUNTANT.id],
      )
      await sql.query("set local session_replication_role = origin")

      await installSeatReadsBefore(sql)
      const timed = async (schema: "pg_temp" | "public", fn: string) => {
        const started = performance.now()
        const value = (await sql.query(`select ${schema}.${fn}($1) as v`, [year])).rows[0].v
        return { value, ms: Math.round(performance.now() - started) }
      }

      // Before, as the owner with no timeout: the old reads, for the answers.
      await actAsStaff(sql, MANAGER.id)
      await sql.query("reset role")
      const oldStreams = await timed("pg_temp", "year_streams")
      const oldFigures = await timed("pg_temp", "year_seat_figures")

      // After, as a signed-in session under its statement timeout.
      await sql.query("reset role")
      const timeout = (
        await sql.query<{ setting: string }>(
          "select split_part(c, '=', 2) as setting from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticated' and c like 'statement_timeout=%'",
        )
      ).rows[0].setting
      await actAsStaff(sql, MANAGER.id)
      await sql.query(`set local statement_timeout = '${timeout}'`)
      const newStreams = await timed("public", "year_streams")
      const newFigures = await timed("public", "year_seat_figures")
      const stream = (await sql.query<{ id: string }>("select id from public.streams where enrollment_year = $1 order by class_name, position limit 1", [year])).rows[0].id
      const seatsStarted = performance.now()
      await sql.query("select * from public.stream_seats($1)", [stream])
      const seatsMs = Math.round(performance.now() - seatsStarted)
      const queueStarted = performance.now()
      await sql.query("select public.seat_call_queue()")
      const queueMs = Math.round(performance.now() - queueStarted)
      await sql.query("set local statement_timeout = 0")

      console.info(
        `A year of ${1000 + 600} leads: year_streams ${oldStreams.ms} ms before, ${newStreams.ms} ms now; ` +
          `year_seat_figures ${oldFigures.ms} ms before, ${newFigures.ms} ms now; stream_seats ${seatsMs} ms; seat_call_queue ${queueMs} ms`,
      )
      expect(newStreams.value).toEqual(oldStreams.value)
      expect(newFigures.value).toEqual(oldFigures.value)
      const counted = newFigures.value as { classes: { class_name: string; occupied: number; deposit: number; waiting: number }[] }
      expect(counted.classes.map((k) => [k.occupied, k.deposit, k.waiting])).toEqual(Array.from({ length: 5 }, () => [200, 12, 52]))
      expect(newStreams.ms).toBeLessThan(1000)
      expect(newFigures.ms).toBeLessThan(1000)
      expect(seatsMs).toBeLessThan(1000)
      expect(queueMs).toBeLessThan(1000)
    })
  })
})
