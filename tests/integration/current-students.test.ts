import { randomUUID } from "node:crypto"

import type { Client } from "pg"
import { beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { addCurrentStudent, flushSeats } from "../support/current-students"
import { actAsStaff, asSystem, createThrowawayStaff, inRolledBackTransaction } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN, type FixtureStaff } from "../support/fixtures"
import { asOwner, child, holder, named, open, placements, refusal, streamYears, thisYear, today } from "../support/streams"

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
})

describe("the permission", () => {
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
})

describe("the Sibling rule with no custodian", () => {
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
