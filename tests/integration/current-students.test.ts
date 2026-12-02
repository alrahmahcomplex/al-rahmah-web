import { randomInt, randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { searchCheckIn } from "@/lib/services/check-in-search"
import { moveCurrentStudent, removeCurrentStudent } from "@/lib/services/current-students"
import { countLeadsByYear, createLead, getLead, searchLeads } from "@/lib/services/leads"

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, asSystem, createThrowawayStaff, inOneSnapshot, inRolledBackTransaction, signedIn, unusedAdmissionNumber, whileUnchanged } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN, type FixtureStaff } from "../support/fixtures"
import { withoutSchools } from "../support/schools"
import { asOwner, child, daysAgo, holder, named, open, placements, refusal, streamYears, thisYear, today } from "../support/streams"

// Current students (#581, slice B1a; ADR 0009): leads marked
// `current_student` that hold a seat with no payment. The import comes in
// slice B1b, so these tests put each student on file the way it will
// (tests/support/current-students.ts). Every name is made up. Streams are
// opened inside each test's rolled-back transaction.

const yearAndClasses = streamYears()

// A head of school, and someone who holds every other permission that
// touches an applicant, the import of applicants included.
let HEAD: FixtureStaff
let NOT_HEAD: FixtureStaff
beforeAll(async () => {
  HEAD = await createThrowawayStaff(["leads.view", "current_students.manage"])
  NOT_HEAD = await createThrowawayStaff([
    "leads.view", "leads.create", "leads.edit", "leads.decline", "leads.close", "leads.import", "leads.export",
    "follow_ups.record", "interviews.record", "visits.record", "payments.view", "payments.record",
    "academic_years.manage", "reopenings.approve", "discounts.approve", "reports.view",
  ])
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

async function pay(sql: Client, leadId: string, amount: number, type = "initial_deposit") {
  await as(sql, ACCOUNTANT)
  try {
    await sql.query("select public.record_school_fee_payment($1, $2, $3, $4, $5)", [leadId, type, amount, today, randomUUID()])
  } finally {
    await asOwner(sql)
  }
}

const payRefusal = (sql: Client, leadId: string, amount: number) =>
  refused(sql, ACCOUNTANT, "select public.record_school_fee_payment($1, 'initial_deposit', $2, $3, $4)", [leadId, amount, today, randomUUID()])

type Figures = {
  class_name: string
  occupied: number
  deposit: number
  first_instalment: number
  full: number
  waiting: number
  streams: { label: string | null; occupied: number; deposit: number; first_instalment: number; full: number; free: number }[]
}

async function figures(sql: Client, year: number, className: string): Promise<Figures> {
  await as(sql, MANAGER)
  try {
    const { rows } = await sql.query<{ f: { classes: Figures[] } }>("select public.year_seat_figures($1) as f", [year])
    return rows[0].f.classes.find((c) => c.class_name === className) as Figures
  } finally {
    await asOwner(sql)
  }
}

type Outlook = { waiting: boolean; blocked: boolean; no_empty_seat: boolean; has_streams: boolean; current_student: boolean; placed: { label: string | null } | null; would_take: { label: string | null } | null }

async function outlook(sql: Client, leadId: string): Promise<Outlook> {
  await as(sql, MANAGER)
  try {
    return (await sql.query<{ o: Outlook }>("select public.lead_seat_outlook($1) as o", [leadId])).rows[0].o
  } finally {
    await asOwner(sql)
  }
}

/** Opens a stream as the Manager; `label` null opens one with no label. */
async function openAs(sql: Client, year: number, className: string, label: string | null, takes: string, seats: number) {
  await as(sql, MANAGER)
  try {
    await sql.query("select public.open_stream($1, $2, $3, $4, $5, $6)", [year, className, label, takes, seats, randomUUID()])
  } finally {
    await asOwner(sql)
  }
}

/** A current student, placed or waiting: added and synced on their own, so the order of several is the order they were added. */
async function seated(sql: Client, year: number, className: string, input: Parameters<typeof addCurrentStudent>[3] = {}) {
  const id = await addCurrentStudent(sql, year, className, input)
  await flushSeats(sql)
  return id
}

async function lead(sql: Client, id: string) {
  const { rows } = await sql.query<Record<string, string | null>>(
    `select l.status::text, l.class_name::text, l.declined_reason::text, l.declined_explanation, l.student_name,
            l.gender::text, l.day_or_boarding::text, l.father_full_name, l.status_before_decline::text
     from public.leads l where l.id = $1`,
    [id],
  )
  return rows[0]
}

const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

/** An applicant who visited and has no interview: one who may not pay yet. */
async function visitor(year: number, className: string): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: `Visitor Parent ${randomUUID().slice(0, 6)}`, relationship: "Mother", phone: phone() } },
    student: { fullName: `Visitor ${randomUUID().slice(0, 8)} Pupil`, className: className as never, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: daysAgo(1) },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  await asSystem((sql) => sql.query("update public.leads set enrollment_year = $2 where id = $1", [created.data.leadId, year]))
  return created.data.leadId
}

describe("the record", () => {
  test("only a current student may lack a custodian, a relationship and a Visit date; their marks never change; none is made outside the import", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c)
      const row = await sql.query("select status::text, visit_date, guardian_contact_id, custodian_relationship, father_full_name from public.leads where id = $1", [student])
      // Three names in the file are the student's own: no father's name comes from them.
      expect(row.rows[0]).toEqual({ status: "Interviewed", visit_date: null, guardian_contact_id: null, custodian_relationship: null, father_full_name: null })

      // An applicant keeps every rule.
      expect(await refusal(sql, "update public.leads set guardian_contact_id = null where id = $1", [applicant])).toContain("leads_custodian_check")
      expect(await refusal(sql, "update public.leads set custodian_relationship = null where id = $1", [applicant])).toContain("leads_custodian_check")
      expect(await refusal(sql, "update public.leads set visit_date = null where id = $1", [applicant])).toContain("leads_check")
      expect(await refusal(sql, "update public.leads set current_student = true, moved_up_from_class = 'KG 1', imported_name_key = 'x' where id = $1", [applicant])).toBe("current_student_locked")

      // The marks are set once.
      for (const change of ["current_student = false", "moved_up_from_class = 'FORM 3'", "moved_up_from_label = 'Z'", "imported_name_key = 'someone else'", "current_student_withdrawn = true"]) {
        expect(await refusal(sql, `update public.leads set ${change} where id = $1`, [student]), change).toBe("current_student_locked")
      }
      // Even the database owner removes or moves one only through the functions for it.
      expect(await refusal(sql, "update public.leads set class_name = 'FORM 4' where id = $1", [student])).toBe("current_student_locked")
      expect(await refusal(sql, "update public.leads set enrollment_year = enrollment_year + 1 where id = $1", [student])).toBe("current_student_locked")
      expect(await refusal(sql, "update public.leads set status = 'Declined', declined_reason = 'Other', declined_explanation = 'By hand', declined_at = now(), status_before_decline = 'Interviewed' where id = $1", [student])).toBe("current_student_locked")
      expect(await refusal(sql, "update public.leads set referral_code = 'SAM-403' where id = $1", [student])).toBe("current_student_locked")

      // No insert marks a lead as one outside the import's path.
      expect(
        await refusal(
          sql,
          `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key)
           values ('ADMSN-X0001', 'NOT IMPORTED PUPIL', 'STD 3', $1, 'Day', 'Interviewed', true, 'STD 2', 'not imported pupil')`,
          [year],
        ),
      ).toBe("current_student_locked")
    })
  })

  test("an applicant still gets a derived father's name", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c)
    const { rows } = await asSystem((sql) => sql.query<{ source: string | null }>("select father_full_name_source::text as source from public.leads where id = $1", [applicant]))
    expect(rows[0].source).toBe("derived")
  })
})

describe("the permission", () => {
  test("current_students.manage brings leads.view, and goes when leads.view is taken away", async () => {
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const made = await sql.query<{ id: string; permissions: string[] }>(
        "insert into public.roles (name, permissions) values ($1, array['current_students.manage']) returning id, permissions",
        [`Head ${randomUUID().slice(0, 8)}`],
      )
      expect(withoutSchools(made.rows[0].permissions)).toEqual(["current_students.manage", "leads.view"])
      const after = await sql.query<{ permissions: string[] }>("update public.roles set permissions = array['current_students.manage'] where id = $1 returning permissions", [made.rows[0].id])
      expect(after.rows[0].permissions).toEqual([])
      // A write that skips the trigger still can't leave the one without the other.
      await sql.query("set local session_replication_role = replica")
      expect(await refusal(sql, "update public.roles set permissions = array['current_students.manage'] where id = $1", [made.rows[0].id])).toContain(
        "roles_current_students_manage_needs_leads_view",
      )
    })
  })

  test("only a head removes or moves a current student; every other route to the same change refuses them", async () => {
    const { year, classes: [c, other] } = await yearAndClasses(2)
    const applicant = await child(year, c)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c, { gender: "Boy" })

      // Without the permission, whatever else the role holds.
      expect(await refused(sql, NOT_HEAD, "select public.remove_current_student($1)", [student])).toBe("not_permitted")
      expect(await refused(sql, NOT_HEAD, "select public.move_current_student($1, $2)", [student, other])).toBe("not_permitted")
      // The existing routes to a removal, a move, an interview, a follow-up or a code.
      expect(await refused(sql, NOT_HEAD, "select public.decline_lead($1, 'Other', 'Left the school')", [student])).toBe("not_permitted")
      expect(await refused(sql, NOT_HEAD, "select public.mark_lead($1, 'Inactive', 'Family requested closure', null)", [student])).toBe("not_permitted")
      expect(await refused(sql, NOT_HEAD, "select public.update_lead_details($1, $2)", [student, { class_name: other }])).toBe("not_permitted")
      expect(await refused(sql, NOT_HEAD, "select public.update_lead_details($1, $2)", [student, { enrollment_year: thisYear + 1 }])).toBe("not_permitted")
      expect(await refused(sql, NOT_HEAD, "select public.register_for_interview($1)", [student])).toBe("not_permitted")
      expect(await refused(sql, NOT_HEAD, "select public.schedule_follow_up($1, public.tanzania_today() + 3, null)", [student])).toBe("not_permitted")
      expect(
        await refused(sql, NOT_HEAD, "select public.record_follow_up($1, null, 'Spoke to the parent.', 'Phone call', $2, now(), 'next_date', public.tanzania_today() + 3)", [student, NOT_HEAD.id]),
      ).toBe("not_permitted")
      expect(await refused(sql, MANAGER, "select public.set_lead_referral_code($1, 'SAM-403')", [student])).toBe("not_permitted")
      expect(await refused(sql, MANAGER, "select public.send_group_invitation($1, 'copy', $2, 'https://chat.whatsapp.com/x', 'group_invitation_v1')", [student, year])).toBe("forbidden")
      await as(sql, MANAGER)
      const offer = await sql.query<{ o: { blocked: string } }>("select public.lead_group_invitation($1) as o", [student])
      expect(offer.rows[0].o.blocked).toBe("current_student")
      await asOwner(sql)
      expect((await lead(sql, student)).status).toBe("Interviewed")

      // Their other details stay open to leads.edit.
      await as(sql, NOT_HEAD)
      await sql.query("select public.update_lead_details($1, $2)", [student, { full_name: "CORRECTED CURRENT PUPIL", gender: "Girl", day_or_boarding: "Boarding" }])
      await asOwner(sql)
      expect(await lead(sql, student)).toMatchObject({ student_name: "CORRECTED CURRENT PUPIL", gender: "Girl", day_or_boarding: "Boarding", class_name: c, father_full_name: null })

      // The head's functions act on current students only.
      expect(await refused(sql, HEAD, "select public.remove_current_student($1)", [applicant])).toBe("not_found")
      expect(await refused(sql, HEAD, "select public.move_current_student($1, $2)", [applicant, other])).toBe("not_found")
      expect(await refused(sql, HEAD, "select public.move_current_student($1, $2)", [student, c])).toBe("no_change")
      expect(await refused(sql, HEAD, "select public.move_current_student($1, 'STD 9')", [student])).toBe("invalid")
      expect(await refused(sql, HEAD, "select public.remove_current_student($1)", [student])).toBe("no refusal")
    })
  })
})

describe("the Occupied seat", () => {
  test("a current student holds a desk with no payment; a new student's deposit is refused when only occupied desks are left; the kind follows what is paid and the desk never moves", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const newcomer = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const student = await seated(sql, year, c, { gender: "Girl" })
      expect(await placements(sql, [student])).toEqual({ [student]: "A" })
      expect(await figures(sql, year, c)).toMatchObject({ occupied: 1, deposit: 0, waiting: 0, streams: [{ occupied: 1, deposit: 0, free: 0 }] })
      expect(await outlook(sql, student)).toMatchObject({ current_student: true, waiting: false, blocked: false, placed: { label: "A" } })

      // Occupied is not free (owner). Since Build 2 (#590) the new student's
      // deposit goes over the seats, and only once staff saw that case: a
      // payment recorded with no case is refused.
      expect(await outlook(sql, newcomer)).toMatchObject({ blocked: false, no_empty_seat: true, current_student: false })
      expect(await payRefusal(sql, newcomer, 300_000)).toBe("seat_outcome_changed")

      const placedAt = async () => (await sql.query<{ at: string }>("select changed_at::text as at from public.seat_placements where lead_id = $1", [student])).rows[0].at
      const before = await placedAt()
      const fee = (await sql.query<{ school_fee: number; first_amount: number }>("select school_fee, first_amount from public.lead_fee_amounts($1)", [student])).rows[0]

      // No interview, and never refused for a seat: it is theirs.
      await pay(sql, student, 300_000)
      await flushSeats(sql)
      expect((await figures(sql, year, c)).streams[0]).toMatchObject({ occupied: 0, deposit: 1, first_instalment: 0, full: 0 })
      await pay(sql, student, fee.first_amount - 300_000, "first_instalment")
      await flushSeats(sql)
      expect((await figures(sql, year, c)).streams[0]).toMatchObject({ occupied: 0, deposit: 0, first_instalment: 1, full: 0 })
      await pay(sql, student, fee.school_fee - fee.first_amount, "second_instalment")
      await flushSeats(sql)
      expect((await figures(sql, year, c)).streams[0]).toMatchObject({ occupied: 0, deposit: 0, first_instalment: 0, full: 1, free: 0 })
      expect(await placements(sql, [student])).toEqual({ [student]: "A" })
      expect(await placedAt()).toBe(before)
    })
  })

  test("a correction back to nothing paid leaves a current student Occupied, where a new student loses the seat", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const newcomer = await holder(year, c, "Boy", 4)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 2)
      const student = await seated(sql, year, c, { gender: "Boy" })
      await pay(sql, student, 300_000)
      await flushSeats(sql)
      expect(await placements(sql, [student, newcomer])).toEqual({ [student]: "A", [newcomer]: "A" })

      await as(sql, ACCOUNTANT)
      await sql.query(
        `select public.adjust_school_fee_payment(p.id, 'Duplicate entry', true, null, null, null, 'Entered twice.', gen_random_uuid())
         from public.school_fee_payments p where p.lead_id = any ($1)`,
        [[student, newcomer]],
      )
      await flushSeats(sql)
      expect(await placements(sql, [student, newcomer])).toEqual({ [student]: "A", [newcomer]: null })
      expect((await figures(sql, year, c)).streams[0]).toMatchObject({ occupied: 1, deposit: 0, free: 1 })
    })
  })

  test("the stream with the old label is tried first: before an earlier stream, before a stream with no label, whatever the capitals; then the first that takes the child", async () => {
    const { year, classes: [c, single] } = await yearAndClasses(2)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      // A stream with no label comes first: a comparison that yields null must not sort it ahead.
      await openAs(sql, year, c, null, "Mixed", 3)
      await openAs(sql, year, c, "B", "Mixed", 2)
      const sameLabel = await seated(sql, year, c, { label: "B" })
      const lowerCase = await seated(sql, year, c, { label: "b" })
      const labelFull = await seated(sql, year, c, { label: "B" })
      const noLabel = await seated(sql, year, c, { label: null })
      const noSuchLabel = await seated(sql, year, c, { label: "Z" })
      const overflow = await seated(sql, year, c, { label: "B" })
      expect(await placements(sql, [sameLabel, lowerCase, labelFull, noLabel, noSuchLabel, overflow])).toEqual({
        [sameLabel]: "B",
        [lowerCase]: "B",
        [labelFull]: null,
        [noLabel]: null,
        [noSuchLabel]: null,
        [overflow]: null,
      })
      // The three with a null label above sit in the stream with no label; the last one waits.
      const where = await sql.query<{ lead_id: string; placed: boolean; waiting: boolean }>(
        "select lead_id, stream_id is not null as placed, waiting_class is not null as waiting from public.seat_placements where lead_id = any ($1)",
        [[labelFull, noLabel, noSuchLabel, overflow]],
      )
      const at = Object.fromEntries(where.rows.map((r) => [r.lead_id, r.placed ? "seat" : r.waiting ? "waits" : "nothing"]))
      expect(at).toEqual({ [labelFull]: "seat", [noLabel]: "seat", [noSuchLabel]: "seat", [overflow]: "waits" })
      expect(await outlook(sql, overflow)).toMatchObject({ waiting: true, blocked: false, placed: null })
      expect(await figures(sql, year, c)).toMatchObject({ occupied: 6, waiting: 1 })

      // The label's stream does not take the child: the first that does.
      await openAs(sql, year, single, "A", "Boys", 1)
      await openAs(sql, year, single, "B", "Girls", 1)
      const boyFromB = await seated(sql, year, single, { label: "B", gender: "Boy" })
      expect(await placements(sql, [boyFromB])).toEqual({ [boyFromB]: "A" })
    })
  })

  test("the reads that foresee a seat follow the same order: a payment's stream, and a Boy or girl correction", async () => {
    const { year, classes: [c, three] } = await yearAndClasses(2)
    const newcomer = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      await open(sql, year, c, "B", "Mixed", 1)
      // On file and not placed yet: stream_fit gives them their seat first, the one labelled B.
      const unplaced = await addCurrentStudent(sql, year, c, { label: "B" })
      expect((await outlook(sql, newcomer)).would_take).toMatchObject({ label: "A" })
      // And the student asking is promised the stream with their own old label.
      expect((await outlook(sql, unplaced)).would_take).toMatchObject({ label: "B" })

      await open(sql, year, three, "A", "Girls", 1)
      await open(sql, year, three, "B", "Girls", 1)
      await open(sql, year, three, "C", "Boys", 1)
      const student = await seated(sql, year, three, { label: "B", gender: "Boy" })
      expect(await placements(sql, [student])).toEqual({ [student]: "C" })
      await as(sql, ADMISSIONS)
      const moves = await sql.query<{ o: { moves: boolean; would_take: { label: string } | null } }>("select public.lead_gender_outlook($1, 'Girl') as o", [student])
      expect(moves.rows[0].o).toMatchObject({ moves: true, would_take: { label: "B" } })
    })
  })

  test("a waiting current student takes the next desk before a waiting new student, pays while waiting, and a class with no streams holds no seat until one opens", async () => {
    const { year, classes: [c, bare] } = await yearAndClasses(2)
    const first = await holder(year, c, "Boy", 6)
    const second = await holder(year, c, "Boy", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const student = await seated(sql, year, c, { gender: "Boy" })
      expect(await placements(sql, [first, second, student])).toEqual({ [first]: "A", [second]: null, [student]: null })
      expect(await outlook(sql, student)).toMatchObject({ waiting: true, blocked: false })
      // A waiting current student's payment is accepted: they hold their place.
      await pay(sql, student, 100_000)
      await flushSeats(sql)
      expect(await outlook(sql, student)).toMatchObject({ waiting: true, blocked: false })

      await openAs(sql, year, c, "B", "Mixed", 1)
      expect(await placements(sql, [second, student])).toEqual({ [second]: null, [student]: "B" })

      const unplaced = await seated(sql, year, bare, { gender: "Girl" })
      expect((await sql.query("select 1 from public.seat_placements where lead_id = $1", [unplaced])).rowCount).toBe(0)
      expect(await outlook(sql, unplaced)).toMatchObject({ has_streams: false, waiting: false, blocked: false })
      await openAs(sql, year, bare, "A", "Mixed", 1)
      expect(await placements(sql, [unplaced])).toEqual({ [unplaced]: "A" })
    })
  })

  test("a desk that opens goes to a current student before a new student who kept a turn from an earlier sync", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await holder(year, c, "Boy", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const first = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await openAs(sql, year, c, "A", "Mixed", 1)
      await flushSeats(sql)
      expect(await placements(sql, [first, applicant])).toEqual({ [first]: "A", [applicant]: null })
      // The new student keeps a turn ahead of newcomers, as a child whose row was busy does.
      await sql.query("select public.queue_seat_retry($1, $2, $3)", [applicant, year, c])
      const second = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await openAs(sql, year, c, "B", "Mixed", 1)
      await flushSeats(sql)
      expect(await placements(sql, [second, applicant])).toEqual({ [second]: "B", [applicant]: null })
    })
  })

  test("the stream page's read lists current students first, as Occupied; a payment changes a desk's kind and not its place; names go only to leads.view", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const newcomer = await holder(year, c, "Boy", 4)
    const seatsOnly = await createThrowawayStaff(["payments.view"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const stream = await open(sql, year, c, "A", "Mixed", 4)
      const one = await seated(sql, year, c)
      const two = await seated(sql, year, c)
      type Desk = { seat: number; lead_id: string; admission_number: string; student_name: string | null; kind: string; locked: boolean; current_student: boolean; booked_on: string | null; paid: string }
      const desks = async (staff: { id: string }) => {
        await as(sql, staff)
        const { rows } = await sql.query<Desk>("select * from public.stream_seats($1) order by seat", [stream.id])
        await asOwner(sql)
        return rows
      }
      const before = await desks(MANAGER)
      // Placed in one transaction, the two keep the order of their Admission Numbers.
      const [first, second] = [one, two].toSorted((a, b) =>
        (before.find((d) => d.lead_id === a)?.admission_number ?? "").localeCompare(before.find((d) => d.lead_id === b)?.admission_number ?? ""),
      )
      expect(before.map((d) => [d.seat, d.lead_id, d.kind, d.locked, d.current_student])).toEqual([
        [1, first, "occupied", false, true],
        [2, second, "occupied", false, true],
        [3, newcomer, "booked", false, false],
      ])
      expect(before[0]).toMatchObject({ booked_on: null, paid: "0" })

      // The second one pays: Booked now, and still the second desk.
      await pay(sql, second, 300_000)
      await flushSeats(sql)
      expect((await desks(MANAGER)).map((d) => [d.seat, d.lead_id, d.kind])).toEqual([
        [1, first, "occupied"],
        [2, second, "booked"],
        [3, newcomer, "booked"],
      ])
      expect((await desks(seatsOnly)).map((d) => d.student_name)).toEqual([null, null, null])
      expect((await desks(MANAGER)).every((d) => d.student_name !== null)).toBe(true)
    })
  })

  test("a lead that is not a current student still needs a passed interview to pay", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await visitor(year, c)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c)
      expect(await payRefusal(sql, applicant, 300_000)).toBe("not_passed")
      expect(await payRefusal(sql, student, 300_000)).toBe("no refusal")
    })
  })
})

describe("seats filled and empty", () => {
  // Home's Seats chart, Reports' Seats by class, the Seats screen, the
  // top-bar search and the class and stream pages count the seats filled
  // and empty (B3a). Each reads one of these three, and each must count an
  // Occupied seat as filled: filled + empty = seats, per stream, per class
  // and for the year.
  test("every seat read counts an Occupied seat as filled, so filled and empty add up to the seats", async () => {
    const { year, classes: [c, other] } = await yearAndClasses(2)
    const newcomer = await holder(year, c, "Girl", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 4)
      await open(sql, year, c, "B", "Mixed", 3)
      await open(sql, year, other, "A", "Mixed", 2)
      const students = []
      for (let i = 0; i < 4; i++) students.push(await seated(sql, year, c, { gender: "Boy", label: "A" }))
      students.push(await seated(sql, year, c, { gender: "Girl", label: "B" }))
      // A class full of current students who have not paid.
      const full = [await seated(sql, year, other, { gender: "Boy", label: "A" }), await seated(sql, year, other, { gender: "Boy", label: "A" })]
      // One current student pays a deposit: Booked, no longer Occupied.
      await pay(sql, students[0], 300_000)
      await flushSeats(sql)
      expect(Object.values(await placements(sql, [newcomer, ...students, ...full]))).toEqual(Array(8).fill(expect.any(String)))

      await as(sql, MANAGER)
      type StreamFigures = { id: string; seats: number; full: number; first_instalment: number; deposit: number; occupied: number; free: number }
      type ClassFigures = { class_name: string; streams: StreamFigures[]; full: number; first_instalment: number; deposit: number; occupied: number; waiting: number }
      type YearStream = { id: string; seats: number; placed: number }
      const figures = (await sql.query<{ f: { classes: ClassFigures[] } }>("select public.year_seat_figures($1) as f", [year])).rows[0].f.classes
      const streams = (await sql.query<{ y: { classes: { class_name: string; streams: YearStream[] }[] } }>("select public.year_streams($1) as y", [year])).rows[0].y.classes
      const filled = (s: StreamFigures) => Number(s.full) + Number(s.first_instalment) + Number(s.deposit) + Number(s.occupied)
      let yearSeats = 0
      let yearFilled = 0
      let yearEmpty = 0
      for (const entry of figures.filter((each) => each.streams.length > 0)) {
        for (const stream of entry.streams) {
          // Reports' row and Home's capsule: filled + empty = seats.
          expect(filled(stream) + Number(stream.free)).toBe(Number(stream.seats))
          // The Seats screen and the search: "N of M seats filled" and "N empty".
          const read = streams.find((each) => each.class_name === entry.class_name)?.streams.find((each) => each.id === stream.id)
          expect(Number(read?.placed)).toBe(filled(stream))
          // The class and stream pages: a desk a child placed, Occupied while unpaid.
          const desks = (await sql.query<{ kind: string }>("select kind from public.stream_seats($1)", [stream.id])).rows
          expect(desks.length).toBe(filled(stream))
          expect(desks.filter((desk) => desk.kind === "occupied").length).toBe(Number(stream.occupied))
        }
        const sum = (pick: (s: StreamFigures) => number) => entry.streams.reduce((total, s) => total + pick(s), 0)
        // Every seat holder is placed here, so the class totals are the streams added up.
        expect(Number(entry.waiting)).toBe(0)
        expect(Number(entry.occupied)).toBe(sum((s) => Number(s.occupied)))
        expect(Number(entry.full) + Number(entry.first_instalment) + Number(entry.deposit) + Number(entry.occupied)).toBe(sum(filled))
        expect(sum(filled) + sum((s) => Number(s.free))).toBe(sum((s) => Number(s.seats)))
        yearSeats += sum((s) => Number(s.seats))
        yearFilled += sum(filled)
        yearEmpty += sum((s) => Number(s.free))
      }
      expect(yearFilled + yearEmpty).toBe(yearSeats)

      const byClass = (name: string) => figures.find((each) => each.class_name === name) as ClassFigures
      const total = (entry: ClassFigures, pick: (s: StreamFigures) => number) => entry.streams.reduce((n, s) => n + pick(s), 0)
      // The newcomer, the one who paid and four Occupied; one seat empty.
      expect(byClass(c)).toMatchObject({ occupied: 4 })
      expect(total(byClass(c), filled)).toBe(6)
      expect(total(byClass(c), (s) => Number(s.free))).toBe(1)
      // Two Occupied in two seats: the class is full, not empty.
      expect(byClass(other)).toMatchObject({ occupied: 2, full: 0, first_instalment: 0, deposit: 0 })
      expect(byClass(other).streams).toMatchObject([{ seats: 2, occupied: 2, free: 0 }])
      await asOwner(sql)
    })
  })
})

describe("removing and moving", () => {
  test("removing frees the desk for the child waiting, in the same commit; it is refused once a payment counts; a reopening brings the student back with no interview", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const waiting = await holder(year, c, "Boy", 3)
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      // The one desk goes to the current student, ahead of the new student who paid.
      const leaver = await addCurrentStudent(sql, year, c, { gender: "Boy" })
      await openAs(sql, year, c, "A", "Mixed", 1)
      await flushSeats(sql)
      const payer = await seated(sql, year, c, { gender: "Boy" })
      expect(await placements(sql, [leaver, payer, waiting])).toEqual({ [leaver]: "A", [payer]: null, [waiting]: null })

      await pay(sql, payer, 300_000)
      expect(await refused(sql, HEAD, "select public.remove_current_student($1)", [payer])).toBe("has_payments")

      await as(sql, HEAD)
      await sql.query("select public.remove_current_student($1)", [leaver])
      await flushSeats(sql)
      expect(await lead(sql, leaver)).toMatchObject({ status: "Declined", declined_reason: "Other", declined_explanation: "Left the school", status_before_decline: "Interviewed" })
      // The freed desk goes to the first child waiting: the other current student.
      expect(await placements(sql, [leaver, payer, waiting])).toEqual({ [leaver]: null, [payer]: "A", [waiting]: null })
      // Removed is closed: nothing more is done to them until a reopening.
      expect(await refused(sql, HEAD, "select public.remove_current_student($1)", [leaver])).toBe("lead_closed")
      expect(await refused(sql, HEAD, "select public.move_current_student($1, 'FORM 4')", [leaver])).toBe("lead_closed")
      expect(await payRefusal(sql, leaver, 300_000)).toBe("lead_closed")

      // The approver chose a retake; a current student never sits one.
      await as(sql, ADMISSIONS)
      const request = await sql.query<{ id: string }>("select public.raise_reopening_request($1, 'The family stays after all.', 'lead') as id", [leaver])
      await as(sql, MANAGER)
      await sql.query("select public.approve_reopening_request($1, false)", [request.rows[0].id])
      await flushSeats(sql)
      expect((await lead(sql, leaver)).status).toBe("Interviewed")
      expect((await sql.query<{ enrol_without_retake: boolean }>("select enrol_without_retake from public.reopening_requests where id = $1", [request.rows[0].id])).rows[0].enrol_without_retake).toBe(true)
      expect(await refused(sql, NOT_HEAD, "select public.register_for_interview($1)", [leaver])).toBe("not_permitted")
      // Back among the holders, waiting: the desk went to the other child. No follow-up date is asked of them.
      expect(await outlook(sql, leaver)).toMatchObject({ waiting: true, blocked: false })
      expect((await sql.query("select 1 from public.follow_up_date_needed() n where n.lead_id = $1", [leaver])).rowCount).toBe(0)
      expect(await payRefusal(sql, leaver, 300_000)).toBe("no refusal")
    })
  })

  test("moving frees the old class's desk, places the student in the new class, and their fee follows the class", async () => {
    const { year, classes: [from, to] } = await yearAndClasses(2, ["STD 1", "FORM 1"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, from, "A", "Mixed", 1)
      await open(sql, year, to, "A", "Mixed", 1)
      await open(sql, year, to, "B", "Mixed", 1)
      const student = await seated(sql, year, from, { gender: "Girl", label: "B" })
      const fee = async () => (await sql.query<{ school_fee: number }>("select school_fee from public.lead_fee_amounts($1)", [student])).rows[0].school_fee
      const feeBefore = await fee()

      await as(sql, HEAD)
      await sql.query("select public.move_current_student($1, $2)", [student, to])
      await flushSeats(sql)
      expect((await lead(sql, student)).class_name).toBe(to)
      expect(await fee()).not.toBe(feeBefore)
      expect((await figures(sql, year, from)).streams[0]).toMatchObject({ occupied: 0, free: 1 })
      // The label still leads: B in the new class.
      const seat = await sql.query<{ class_name: string; label: string }>(
        "select s.class_name::text, s.label from public.seat_placements p join public.streams s on s.id = p.stream_id where p.lead_id = $1",
        [student],
      )
      expect(seat.rows).toEqual([{ class_name: to, label: "B" }])
    })
  })
})

describe("who reads a name", () => {
  test("the Seats reads give names only to leads.view", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const seatsOnly = await createThrowawayStaff(["payments.view"])
    // Both schools: without leads.view or payments.view a role holds none (#616),
    // and a role with no school sees no student at all.
    const streamsOnly = await createThrowawayStaff(["academic_years.manage", "school.primary", "school.secondary"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      const placed = await seated(sql, year, c, { name: "PLACED CURRENT PUPIL", label: "A" })
      const waiting = await seated(sql, year, c, { name: "WAITING CURRENT PUPIL" })

      type Waiting = { lead_id: string; student_name: string | null; admission_number: string; priority: string | null; reached_on: string | null; current_student: boolean; old_label: string | null }
      const waitingFor = async (staff: { id: string }) => {
        await as(sql, staff)
        const { rows } = await sql.query<{ y: { classes: { class_name: string; waiting: Waiting[] }[] } }>("select public.year_streams($1) as y", [year])
        await asOwner(sql)
        return rows[0].y.classes.find((x) => x.class_name === c)?.waiting ?? []
      }
      expect(await waitingFor(MANAGER)).toEqual([
        expect.objectContaining({ lead_id: waiting, student_name: "WAITING CURRENT PUPIL", priority: null, reached_on: null, current_student: true, old_label: null }),
      ])
      const hidden = await waitingFor(seatsOnly)
      expect(hidden).toEqual([expect.objectContaining({ lead_id: waiting, student_name: null })])
      expect(hidden[0].admission_number).toMatch(/^ADMSN-\d{5}$/)

      const childrenFor = async (staff: { id: string }) => {
        await as(sql, staff)
        const { rows } = await sql.query<{ c: { lead_id: string; student_name: string | null; admission_number: string; old_label: string | null }[] }>("select public.year_stream_children($1) as c", [year])
        await asOwner(sql)
        return rows[0].c.filter((x) => x.lead_id === placed)
      }
      expect(await childrenFor(MANAGER)).toEqual([expect.objectContaining({ student_name: "PLACED CURRENT PUPIL", old_label: "A" })])
      expect(await childrenFor(streamsOnly)).toEqual([expect.objectContaining({ student_name: null, admission_number: expect.stringMatching(/^ADMSN-\d{5}$/) })])
    })
  })
})

describe("admissions lists and counts", () => {
  test("a current student, Enrolled by their payments, is in no count of the year's applicants", async () => {
    const { year, classes: [c] } = await yearAndClasses(1, ["STD 2", "STD 3", "STD 4", "STD 5"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const counts = async () => {
        await as(sql, MANAGER)
        const { rows } = await sql.query<Record<string, string>>(
          `select (select coalesce(sum(application_count), 0) from public.home_chart_counts($1) where dimension = 'class') as chart,
                  (select coalesce(sum(lead_count), 0) from public.dashboard_leads_by_class('all', null, $1)) as by_class,
                  public.dashboard_count('enrolled_students', 'all', null, $1) as enrolled,
                  public.dashboard_count('visited_leads', 'all', null, $1) as visited,
                  (public.sibling_lead_counts($1) -> 'previous_school' ->> 'count') as previous_school,
                  (select count(*) from public.check_in_waiting() w join public.leads l on l.id = w.lead_id where l.enrollment_year = $1) as check_in,
                  (select count(*) from public.open_follow_ups() o join public.leads l on l.id = o.lead_id where l.enrollment_year = $1) as follow_ups`,
          [year],
        )
        await asOwner(sql)
        return rows[0]
      }
      const exported = async () => {
        await as(sql, MANAGER)
        const { rows } = await sql.query<{ e: { row_count: number } }>("select public.export_leads($1, array['admission_number']) as e", [{ enrollment_year: year, closure: "all" }])
        await asOwner(sql)
        return rows[0].e.row_count
      }
      const before = { ...(await counts()), exported: await exported() }

      // STD 2 and up with no previous school: an applicant would be counted as missing one.
      const student = await addCurrentStudent(sql, year, c)
      const fee = (await sql.query<{ school_fee: number }>("select school_fee from public.lead_fee_amounts($1)", [student])).rows[0].school_fee
      await pay(sql, student, fee, "full_payment")
      expect((await lead(sql, student)).status).toBe("Enrolled")

      expect({ ...(await counts()), exported: await exported() }).toEqual(before)
    })
  })

  test("the day's applications on Home do not count the day's imported students", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const day = tanzaniaToday()
    await inOneSnapshot(async (sql) => {
      const count = async () => {
        await as(sql, MANAGER)
        const { rows } = await sql.query<{ n: string }>("select coalesce(sum(application_count), 0) as n from public.home_applications_by_day($1, $1)", [day])
        await asOwner(sql)
        return rows[0].n
      }
      const before = await count()
      await addCurrentStudent(sql, year, c)
      expect(await count()).toBe(before)
    })
  })

  test("the applicants list leaves a current student out, a search by name or number finds them, and their own number at check-in names their record", async () => {
    const { year, classes: [from, to] } = await yearAndClasses(2)
    const name = `LISTED ${randomUUID().slice(0, 8).toUpperCase()} PUPIL`
    const id = await asSystem((sql) => addCurrentStudent(sql, year, from, { name }))
    const admissions = await signedIn(ADMISSIONS)
    const read = await getLead(admissions, id)
    if (!read.ok) throw new Error(read.error)
    expect(read.data).toMatchObject({ currentStudent: true, contact: null, status: "Interviewed", visitDate: null })

    const openApplicants = (sql: Client) =>
      sql.query<{ n: number }>("select count(*)::int as n from public.leads where closure is null and not current_student").then((r) => r.rows[0].n)
    const listed = await whileUnchanged(openApplicants, () => searchLeads(admissions, { page: 1 }))
    if (!listed.result.ok) throw new Error(listed.result.error)
    expect(listed.result.data.total).toBe(listed.state)

    const byName = await searchLeads(admissions, { page: 1, query: name })
    const byNumber = await searchLeads(admissions, { page: 1, query: read.data.admissionNumber })
    for (const found of [byName, byNumber]) {
      if (!found.ok) throw new Error(found.error)
      expect(found.data.leads).toEqual([expect.objectContaining({ id, currentStudent: true, imported: false, custodianName: null })])
    }

    const inYear = await asSystem((sql) => sql.query<{ n: number }>("select count(*)::int as n from public.leads where enrollment_year = $1 and not current_student", [year]))
    const counted = await countLeadsByYear(admissions, [year])
    if (!counted.ok) throw new Error(counted.error)
    expect(counted.data.byYear[year]).toBe(inYear.rows[0].n)

    const checkIn = await searchCheckIn(admissions, read.data.admissionNumber)
    expect(checkIn).toEqual({ ok: true, data: { count: 0, rows: [], checkedIn: null, currentStudent: { leadId: id, studentName: name } } })

    // The service wrappers: refused without the permission, then a move and a removal by a head.
    expect(await removeCurrentStudent(admissions, id)).toEqual({ ok: false, error: "forbidden" })
    expect(await moveCurrentStudent(admissions, id, to as never)).toEqual({ ok: false, error: "forbidden" })
    const head = await signedIn(HEAD)
    expect(await moveCurrentStudent(head, id, from as never)).toEqual({ ok: false, error: "no_change" })
    expect(await moveCurrentStudent(head, id, to as never)).toEqual({ ok: true, data: null })
    expect(await removeCurrentStudent(head, id)).toEqual({ ok: true, data: null })
    expect(await removeCurrentStudent(head, id)).toEqual({ ok: false, error: "closed" })
    expect(await removeCurrentStudent(head, randomUUID())).toEqual({ ok: false, error: "not_found" })
  })
})

describe("the Sibling rule with no custodian", () => {
  test("the sibling tick and Sibling of work for a current student with no custodian, and linking two of them ends", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c, "Boy")
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      // A link that never ends shows as a refusal here, not a hung run.
      await sql.query("set local statement_timeout = '20s'")
      const ticked = await addCurrentStudent(sql, year, c)
      const linked = await addCurrentStudent(sql, year, c)
      const alone = await addCurrentStudent(sql, year, c)
      const other = await addCurrentStudent(sql, year, c)

      await as(sql, ADMISSIONS)
      await sql.query("select public.set_prior_sibling($1, 'OLDER SIBLING PUPIL', 'STD 7')", [ticked])
      await asOwner(sql)
      expect((await sql.query("select result::text, source::text from public.lead_sibling_results where lead_id = $1", [ticked])).rows).toEqual([{ result: "ten", source: "prior_sibling" }])
      expect((await sql.query<{ discount: string }>("select discount from public.lead_discount($1)", [ticked])).rows[0].discount).toBe("sibling")

      // Sibling of an applicant: the current student's father's name is asked for, then the link is made.
      const link = async (leadId: string, siblingOf: string) => {
        await as(sql, ADMISSIONS)
        let answer = (await sql.query<{ r: { result: string; group_id?: string } }>("select public.link_sibling($1, $2, 'BABA MZAZI MFANO', null, null, null) as r", [leadId, siblingOf])).rows[0].r
        if (answer.result === "sibling_father_name_needed") {
          answer = (await sql.query<{ r: { result: string; group_id?: string } }>("select public.link_sibling($1, $2, 'BABA MZAZI MFANO', 'BABA MZAZI MFANO', null, null) as r", [leadId, siblingOf])).rows[0].r
        }
        await asOwner(sql)
        return answer
      }
      const withApplicant = await link(linked, applicant)
      expect(withApplicant.result).toBe("linked")
      const group = await sql.query<{ contact_ids: string[] }>("select contact_ids from public.sibling_groups where id = $1", [withApplicant.group_id])
      expect(group.rows[0].contact_ids).toHaveLength(1)
      expect(group.rows[0].contact_ids).not.toContain(null)

      // Two current students with no custodian between them: a group with no contact at all.
      const pair = await link(alone, other)
      expect(pair.result).toBe("linked")
      expect((await sql.query<{ contact_ids: string[] }>("select contact_ids from public.sibling_groups where id = $1", [pair.group_id])).rows[0].contact_ids).toEqual([])
      expect((await sql.query("select 1 from public.sibling_group_members where group_id = $1", [pair.group_id])).rowCount).toBe(2)
    })
  })

  test("a lead with no custodian locks its Sibling group and the Families it reaches, by every locker; an applicant locks only their own Family", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c, "Girl")
    const contact = (await asSystem((sql) => sql.query<{ id: string }>("select guardian_contact_id as id from public.leads where id = $1", [applicant]))).rows[0].id
    const held = async (sql: Client, kind: string, key: string) =>
      (
        await sql.query(
          `select 1 from pg_locks
           where locktype = 'advisory' and pid = pg_backend_pid() and granted and objsubid = 2
             and classid = (hashtext($1)::bigint & 4294967295)::oid and objid = (hashtext($2)::bigint & 4294967295)::oid`,
          [kind, key],
        )
      ).rowCount === 1
    const groupLocks = async (sql: Client) =>
      (await sql.query("select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and objsubid = 2 and classid = (hashtext('sibling_group')::bigint & 4294967295)::oid")).rowCount

    // An applicant in no group: their own Family, and no group, as before.
    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.lock_lead_family($1)", [applicant])
      expect(await held(sql, "lead_family", contact)).toBe(true)
      expect(await groupLocks(sql)).toBe(0)
    })

    await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      const student = await addCurrentStudent(sql, year, c)
      // Grouped by hand, as link_sibling leaves them.
      const group = (await sql.query<{ id: string }>("insert into public.sibling_groups (cause, contact_ids) values ('sibling_link', array[$1::uuid]) returning id", [contact])).rows[0].id
      await sql.query(
        "insert into public.sibling_group_members (lead_id, group_id, legacy, basis, cause, joined_at) values ($1, $3, false, 'matched', 'sibling_link', now()), ($2, $3, false, 'matched', 'sibling_link', now()) on conflict on constraint sibling_group_members_lead_id_key do update set group_id = excluded.group_id, legacy = false, basis = 'matched'",
        [student, applicant, group],
      )
      // One lead; a list of leads (the Academic-year start and a Fee schedule's recompute); a registration naming them as Sibling of.
      for (const lock of ["select public.lock_lead_family($1)", "select public.lock_lead_families(array[$1::uuid])", "select public.lock_registration('{}'::uuid[], array[$1::uuid])"]) {
        await sql.query("savepoint locks")
        expect(await held(sql, "sibling_group", group), lock).toBe(false)
        expect(await held(sql, "lead_family", contact), lock).toBe(false)
        await sql.query(lock, [student])
        expect(await held(sql, "sibling_group", group), lock).toBe(true)
        expect(await held(sql, "lead_family", contact), lock).toBe(true)
        // Leaving the subtransaction lets its locks go.
        await sql.query("rollback to savepoint locks")
      }
    })
  })
})

describe("edges pinned after the review of PR #584", () => {
  test("a parent with no relationship, no relationship with no parent, one student per identity, no Discount code, no closure mark, and a withdrawn student stays Declined", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c)
    const contact = (await asSystem((sql) => sql.query<{ id: string }>("select guardian_contact_id as id from public.leads where id = $1", [applicant]))).rows[0].id
    const spareNumber = await unusedAdmissionNumber()
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const name = `IDENTITY ${randomUUID().slice(0, 8).toUpperCase()} PUPIL`
      const withParent = await addCurrentStudent(sql, year, c, { contactId: contact, name, label: "A" })
      expect((await sql.query("select guardian_contact_id, custodian_relationship from public.leads where id = $1", [withParent])).rows[0]).toEqual({ guardian_contact_id: contact, custodian_relationship: null })
      const alone = await addCurrentStudent(sql, year, c)
      expect(await refusal(sql, "update public.leads set custodian_relationship = 'Mother' where id = $1", [alone])).toContain("leads_custodian_relationship_check")

      // The same year, class, stream and name, capitals aside, is the same student; another stream's namesake is not.
      await expect(addCurrentStudent(sql, year, c, { name: name.toLowerCase(), label: "a" })).rejects.toThrow(/leads_current_student_identity_key/)
      await addCurrentStudent(sql, year, c, { name, label: "B" })

      // No Discount code, even from the import's path: no agent read can ever list one.
      await sql.query("select set_config('app.current_student_path', 'import', true)")
      expect(
        await refusal(
          sql,
          `insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key, referral_code)
           values ($2, 'CODED CURRENT PUPIL', 'STD 3', $1, 'Day', 'Interviewed', true, 'STD 2', 'coded current pupil', 'SAM-403')`,
          [year, spareNumber],
        ),
      ).toContain("leads_current_student_no_code_check")
      await sql.query("select set_config('app.current_student_path', '', true)")

      expect(await refusal(sql, "update public.leads set closure = 'Inactive', closure_reason = 'Family requested closure', closed_at = now() where id = $1", [alone])).toBe("current_student_locked")

      // Withdrawn, as the import's withdrawal will leave them (slice B1b): never back from Declined, and no longer the identity's holder.
      await sql.query("select set_config('app.current_student_path', 'withdraw', true)")
      await sql.query(
        "update public.leads set status = 'Declined', declined_reason = 'Other', declined_explanation = 'Import withdrawn', declined_at = now(), status_before_decline = 'Interviewed', current_student_withdrawn = true where id = $1",
        [withParent],
      )
      await sql.query("select set_config('app.current_student_path', '', true)")
      await sql.query("select public.set_lead_lifecycle_override('reopen')")
      expect(
        await refusal(sql, "update public.leads set status = 'Interviewed', declined_reason = null, declined_explanation = null, declined_at = null, declined_by = null, status_before_decline = null where id = $1", [withParent]),
      ).toBe("current_student_locked")
      await sql.query("select set_config('app.lead_lifecycle_override', '', true)")
      await addCurrentStudent(sql, year, c, { name, label: "A" })
    })
  })

  test("a stream request's student name goes only to leads.view", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const seatsOnly = await createThrowawayStaff(["payments.view"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await open(sql, year, c, "A", "Mixed", 1)
      await seated(sql, year, c)
      const waiting = await seated(sql, year, c, { name: "ASKED FOR PUPIL", gender: "Boy" })
      await as(sql, MANAGER)
      await sql.query("select public.request_stream($1, null, null, null)", [waiting])
      const names = async (staff: { id: string }) => {
        await as(sql, staff)
        const { rows } = await sql.query<{ y: { requests: { lead_id: string | null; student_name: string | null }[] } }>("select public.year_streams($1) as y", [year])
        await asOwner(sql)
        return rows[0].y.requests.filter((r) => r.lead_id === waiting).map((r) => r.student_name)
      }
      expect(await names(MANAGER)).toEqual(["ASKED FOR PUPIL"])
      expect(await names(seatsOnly)).toEqual([null])
    })
  })

  test("an applicant's group invitation does not count a current student on the same parent", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c)
    const contact = (await asSystem((sql) => sql.query<{ id: string }>("select guardian_contact_id as id from public.leads where id = $1", [applicant]))).rows[0].id
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      await addCurrentStudent(sql, year, c, { contactId: contact })
      const url = "https://chat.whatsapp.com/AbCdEf581"
      await sql.query("insert into public.whatsapp_group_links (enrollment_year, url, set_by) values ($1, $2, $3)", [year, url, MANAGER.id])
      await as(sql, MANAGER)
      const sent = await sql.query<{ r: { sibling_lead_ids: string[] } }>("select public.send_group_invitation($1, 'copy', $2, $3, 'group_invitation_v1') as r", [applicant, year, url])
      expect(sent.rows[0].r.sibling_lead_ids).toEqual([])
    })
  })

  test("a parent with no relationship on a current student: the contact's relationship comes from the first child that has one, and a Re-application's relationship counts as differing", async () => {
    const { year, classes: [c] } = await yearAndClasses(1)
    const applicant = await child(year, c)
    const parent = (
      await asSystem((sql) => sql.query<{ id: string; full_name: string; phone: string }>("select g.id, g.full_name, g.phone from public.leads l join public.guardian_contacts g on g.id = l.guardian_contact_id where l.id = $1", [applicant]))
    ).rows[0]
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, c, { contactId: parent.id, name: "REAPPLIED CURRENT PUPIL" })
      // The parent's first child on file, with no relationship; the applicant after them has one.
      await sql.query("update public.leads set created_at = created_at - interval '5 years' where id = $1", [student])
      expect((await sql.query<{ r: string | null }>("select custodian_relationship::text as r from public.contact_first_child_relationship($1)", [parent.id])).rows[0].r).toBe("Mother")

      const sent = {
        contact: { full_name: parent.full_name, relationship: "Father", relationship_description: null, phone: parent.phone, whatsapp: null },
        student: { full_name: "REAPPLIED CURRENT PUPIL", class_name: c, enrollment_year: year, day_or_boarding: "Day" },
      }
      const id = (await sql.query<{ id: string }>("select public.record_re_application($1, $2, $3::jsonb) as id", [student, randomUUID(), JSON.stringify(sent)])).rows[0].id
      const differing = (await sql.query<{ differing_fields: string[] }>("select differing_fields from public.re_applications where id = $1", [id])).rows[0].differing_fields
      expect(differing).toContain("relationship")
    })
  })

  // The school split (#616, ADR 0011): a move into a class the head may not
  // see needs that school too, as a stream there would.
  test("a head of the primary school is refused a move into FORM 1 with no_access; a head of both schools and the Super Admin may make it", async () => {
    const PRIMARY_HEAD = await createThrowawayStaff(["leads.view", "current_students.manage", "school.primary"])
    const BOTH_HEAD = await createThrowawayStaff(["leads.view", "current_students.manage", "school.primary", "school.secondary"])
    const { year } = await yearAndClasses(1, ["STD 7"])
    await inRolledBackTransaction(async (sql) => {
      await named(sql)
      const student = await addCurrentStudent(sql, year, "STD 7", { gender: "Girl" })
      await as(sql, PRIMARY_HEAD)
      await sql.query("savepoint move")
      const answer = await sql.query("select public.move_current_student($1, 'FORM 1')", [student]).then(
        () => ({ message: "no refusal", detail: null as string | null }),
        (error: { message: string; detail?: string }) => ({ message: error.message, detail: error.detail ?? null }),
      )
      await sql.query("rollback to savepoint move")
      await asOwner(sql)
      expect(answer).toEqual({ message: "no_access", detail: '{"school": "secondary"}' })
      expect((await lead(sql, student)).class_name).toBe("STD 7")

      for (const head of [BOTH_HEAD, SUPER_ADMIN]) {
        await sql.query("savepoint each")
        expect(await refused(sql, head, "select public.move_current_student($1, 'FORM 1')", [student]), head.name).toBe("no refusal")
        await as(sql, head)
        await sql.query("select public.move_current_student($1, 'FORM 1')", [student])
        await asOwner(sql)
        expect((await lead(sql, student)).class_name).toBe("FORM 1")
        await sql.query("rollback to savepoint each")
      }
    })
  })
})
