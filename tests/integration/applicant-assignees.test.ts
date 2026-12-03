import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { assignApplicant, getApplicantAssignee, listAssignableStaff, listAssigneesOf, listYearAssignees } from "@/lib/services/applicant-assignees"
import { getLeadHistory } from "@/lib/services/audit"
import { declineLead, markLead } from "@/lib/services/lead-closure"
import { createLead, updateLeadDetails } from "@/lib/services/leads"
import { exportStudents } from "@/lib/services/student-export"

import { asSystem, createThrowawayStaff, secretClient, signedIn, unusedAdmissionNumber } from "../support/db"
import { ADMISSIONS, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Who an applicant is assigned to (prototype D7FoCbSoow7QWMMDAf1MVf v5,
// owner answers of 2026-12-01), against local Supabase: no default, only the
// holder of leads.assign assigns, and only the staff their role manages.
// Also the export of the list as filtered now: exactly the applicants named.

const DAY = 24 * 60 * 60 * 1000
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const nextYear = Number(tanzaniaToday().slice(0, 4)) + 1

function phone() {
  // A leading 05 keeps it clear of the seeded numbers and the other files'.
  return `05${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

async function applicant(): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "Assignee Parent", relationship: "Mother", phone: phone() } },
    student: { fullName: `Assignee ${randomUUID().slice(0, 8)}`, className: "STD 2", enrollmentYear: nextYear, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return created.data.leadId
}

// A current student (#581), imported to hold a seat: not an applicant.
async function currentStudent(): Promise<string> {
  const admissionNumber = await unusedAdmissionNumber()
  return asSystem(async (sql) => {
    await sql.query("select set_config('app.current_student_path', 'import', true)")
    const made = await sql.query<{ id: string }>(
      "insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, current_student, moved_up_from_class, imported_name_key) values ($1, $2, 'STD 3', $3, 'Day', 'Interviewed', true, 'STD 2', $4) returning id",
      [admissionNumber, `CURRENT ${admissionNumber}`, nextYear, `current ${admissionNumber.toLowerCase()}`],
    )
    return made.rows[0].id
  })
}

// A head of admissions whose role manages a secretaries' role, a secretary on
// it, and someone on a role the head doesn't manage.
async function team() {
  const head = await createThrowawayStaff(["leads.view", "leads.assign"])
  const secretary = await createThrowawayStaff(["leads.view"])
  const other = await createThrowawayStaff(["leads.view"])
  await asSystem((sql) => sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, secretary.roleId]))
  return { head, secretary, other }
}

describe("who may be assigned", () => {
  test("is the staff on the roles the assigner's role manages, and no one without leads.assign", async () => {
    const { head, secretary, other } = await team()
    const listed = await listAssignableStaff(await signedIn(head))
    expect(listed.ok && listed.data.map((each) => each.id)).toContain(secretary.id)
    expect(listed.ok && listed.data.map((each) => each.id)).not.toContain(other.id)
    expect(listed.ok && listed.data.map((each) => each.id)).not.toContain(head.id)
    expect(await listAssignableStaff(await signedIn(secretary))).toEqual({ ok: true, data: [] })
  })

  test("leaves out a deactivated member, someone invited who hasn't joined, and a role that sees no school", async () => {
    const { head, secretary } = await team()
    const blind = await createThrowawayStaff(["payments.view"], { noSchool: true })
    const email = `not-joined-${randomUUID().slice(0, 8)}@example.test`
    const invited = await asSystem(async (sql) => {
      await sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, blind.roleId])
      await sql.query("update public.staff_members set active = false where id = $1", [secretary.id])
      const made = await sql.query<{ id: string }>("insert into public.staff_members (full_name, email, role_id) values ($1, $2, $3) returning id", [
        "Not Joined Yet",
        email,
        secretary.roleId,
      ])
      return made.rows[0].id
    })
    // An invite as Staff and roles sends it: a login exists, its email not yet confirmed.
    const { error } = await secretClient().auth.admin.createUser({ email, password: "fixture-password", email_confirm: false })
    if (error) throw new Error(`invite failed: ${error.message}`)
    const linked = await asSystem((sql) => sql.query<{ user_id: string | null }>("select user_id from public.staff_members where id = $1", [invited]))
    expect(linked.rows[0].user_id).not.toBeNull()

    const listed = await listAssignableStaff(await signedIn(head))
    const ids = listed.ok ? listed.data.map((each) => each.id) : []
    expect(ids).not.toContain(secretary.id)
    expect(ids).not.toContain(blind.id)
    expect(ids).not.toContain(invited)
    expect(await assignApplicant(await signedIn(head), await applicant(), invited)).toEqual({ ok: false, error: "not-assignable" })
  })

  test("leaves out a retired role, and the Super Admin, whom no other role manages", async () => {
    const { head, secretary } = await team()
    await asSystem((sql) => sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, SUPER_ADMIN.roleId]).catch(() => null))
    const before = await listAssignableStaff(await signedIn(head))
    expect(before.ok && before.data.map((each) => each.id)).not.toContain(SUPER_ADMIN.id)
    // Nor can the Super Admin pick themselves, which would show their hidden account's name to others.
    const superAdmin = await signedIn(SUPER_ADMIN)
    const theirs = await listAssignableStaff(superAdmin)
    expect(theirs.ok && theirs.data.map((each) => each.id)).not.toContain(SUPER_ADMIN.id)
    expect(theirs.ok && theirs.data.map((each) => each.id)).toContain(secretary.id)
    expect(await assignApplicant(superAdmin, await applicant(), SUPER_ADMIN.id)).toEqual({ ok: false, error: "not-assignable" })
    await asSystem((sql) => sql.query("update public.roles set retired = true where id = $1", [secretary.roleId]))
    const after = await listAssignableStaff(await signedIn(head))
    expect(after.ok && after.data.map((each) => each.id)).not.toContain(secretary.id)
  })

  test("needs leads.view with it: a role given leads.assign alone takes leads.view too", async () => {
    const role = await asSystem(async (sql) => {
      const made = await sql.query<{ permissions: string[] }>("insert into public.roles (name, permissions) values ($1, $2) returning permissions", [
        `Assign alone ${randomUUID().slice(0, 8)}`,
        ["leads.assign"],
      ])
      return made.rows[0]
    })
    expect(role.permissions).toEqual(expect.arrayContaining(["leads.assign", "leads.view"]))

    // Every role keeps leads.view (#622), so leads.assign stays too.
    const { head } = await team()
    const taken = await asSystem((sql) =>
      sql.query<{ permissions: string[] }>("update public.roles set permissions = array_remove(permissions, 'leads.view') where id = $1 returning permissions", [head.roleId]),
    )
    expect(taken.rows[0].permissions).toEqual(expect.arrayContaining(["leads.assign", "leads.view"]))
  })
})

describe("assigning", () => {
  test("starts with nobody, assigns, changes and removes, each once in the history", async () => {
    const { head, secretary } = await team()
    const second = await createThrowawayStaff(["leads.view"], { onRole: secretary.roleId })
    const leadId = await applicant()
    const as = await signedIn(head)

    expect(await getApplicantAssignee(await signedIn(ADMISSIONS), leadId)).toEqual({ ok: true, data: null })

    expect(await assignApplicant(as, leadId, secretary.id)).toEqual({ ok: true, data: { changed: true } })
    expect(await getApplicantAssignee(await signedIn(ADMISSIONS), leadId)).toEqual({ ok: true, data: { id: secretary.id, name: secretary.name } })
    const year = await listYearAssignees(await signedIn(ADMISSIONS), nextYear)
    expect(year.ok && year.data.get(leadId)).toEqual({ id: secretary.id, name: secretary.name })

    // The same person again changes nothing and writes nothing.
    expect(await assignApplicant(as, leadId, secretary.id)).toEqual({ ok: true, data: { changed: false } })
    expect(await assignApplicant(as, leadId, second.id)).toEqual({ ok: true, data: { changed: true } })
    expect(await assignApplicant(as, leadId, null)).toEqual({ ok: true, data: { changed: true } })
    expect(await getApplicantAssignee(await signedIn(ADMISSIONS), leadId)).toEqual({ ok: true, data: null })

    const history = await getLeadHistory(await signedIn(SUPER_ADMIN), leadId)
    const assigned = history.ok ? history.data.entries.filter((entry) => entry.action === "applicant_assigned") : []
    expect(assigned.map((entry) => Object.fromEntries(entry.changes.map((c) => [c.field, c.to])))).toEqual([
      { assignee: null, previous: second.name },
      { assignee: second.name, previous: secretary.name },
      { assignee: secretary.name, previous: null },
    ])
  })

  test("reads every assignee of a year, however many pages, and the same by id", async () => {
    const { head, secretary } = await team()
    const leads = [await applicant(), await applicant(), await applicant()]
    for (const leadId of leads) expect(await assignApplicant(await signedIn(head), leadId, secretary.id)).toEqual({ ok: true, data: { changed: true } })
    const paged = await listYearAssignees(await signedIn(ADMISSIONS), nextYear, { chunk: 1 })
    for (const leadId of leads) expect(paged.ok && paged.data.get(leadId)).toEqual({ id: secretary.id, name: secretary.name })
    const byId = await listAssigneesOf(await signedIn(ADMISSIONS), [...leads, randomUUID()])
    expect(byId.ok && byId.data.size).toBe(3)
    expect(byId.ok && byId.data.get(leads[0])).toEqual({ id: secretary.id, name: secretary.name })
  })

  test("refuses a Declined applicant and a current student", async () => {
    const { head, secretary } = await team()
    const declined = await applicant()
    expect(await declineLead(await signedIn(MANAGER), declined, { reason: "Family changed plans" })).toEqual({ ok: true, data: null })
    expect(await assignApplicant(await signedIn(head), declined, secretary.id)).toEqual({ ok: false, error: "closed" })
    expect(await assignApplicant(await signedIn(head), await currentStudent(), secretary.id)).toEqual({ ok: false, error: "not-found" })
  })

  test("refuses without leads.assign, someone not managed, a closed applicant and a missing one", async () => {
    const { head, secretary, other } = await team()
    const leadId = await applicant()
    expect(await assignApplicant(await signedIn(ADMISSIONS), leadId, secretary.id)).toEqual({ ok: false, error: "forbidden" })
    expect(await assignApplicant(await signedIn(MANAGER), leadId, secretary.id)).toEqual({ ok: false, error: "forbidden" })
    expect(await assignApplicant(await signedIn(head), leadId, other.id)).toEqual({ ok: false, error: "not-assignable" })
    expect(await assignApplicant(await signedIn(head), leadId, head.id)).toEqual({ ok: false, error: "not-assignable" })
    expect(await assignApplicant(await signedIn(head), randomUUID(), secretary.id)).toEqual({ ok: false, error: "not-found" })

    const closed = await markLead(await signedIn(MANAGER), leadId, { mark: "archived", reason: "Admission cycle ended" })
    expect(closed).toEqual({ ok: true, data: null })
    expect(await assignApplicant(await signedIn(head), leadId, secretary.id)).toEqual({ ok: false, error: "closed" })
  })

  test("never writes the table directly, and shows the assignee only to staff who see the applicant", async () => {
    const { head, secretary } = await team()
    const leadId = await applicant()
    await assignApplicant(await signedIn(head), leadId, secretary.id)

    const direct = await (await signedIn(head)).from("applicant_assignees").update({ staff_id: head.id }).eq("lead_id", leadId).select()
    expect(direct.error?.code === "42501" || (direct.data ?? []).length === 0).toBe(true)

    // A role that sees no school reads no assignee row.
    const blind = await createThrowawayStaff(["payments.view"], { noSchool: true })
    const read = await (await signedIn(blind)).from("applicant_assignees").select("staff_id").eq("lead_id", leadId)
    expect(read.data ?? []).toEqual([])
    // Every role holds leads.view (#622), so every staff member reads it.
    expect((await (await signedIn(blind)).rpc("assignee_name", { staff_id: secretary.id })).data).toBe(secretary.name)

    // Staff who view applicants get the names of assignees only, never anyone else's.
    const viewer = await signedIn(ADMISSIONS)
    expect((await viewer.rpc("assignee_name", { staff_id: secretary.id })).data).toBe(secretary.name)
    expect((await viewer.rpc("assignee_name", { staff_id: head.id })).data ?? null).toBeNull()
    expect((await viewer.rpc("assignee_name", { staff_id: SUPER_ADMIN.id })).data ?? null).toBeNull()
  })
})

describe("exporting the list as filtered now", () => {
  test("exports exactly the applicants named, in the list's order", async () => {
    const first = await applicant()
    const second = await applicant()
    const numbers = await asSystem(async (sql) => {
      const found = await sql.query<{ id: string; admission_number: string }>("select id, admission_number from public.leads where id = any ($1)", [[first, second]])
      return new Map(found.rows.map((each) => [each.id, each.admission_number]))
    })
    // A current student among the ids is left out, as from every export.
    const exported = await exportStudents(await signedIn(ADMISSIONS), { leadIds: [second, await currentStudent(), first] }, ["admission_number"])
    expect(exported.ok && exported.data.rows).toEqual([[numbers.get(second)], [numbers.get(first)]])

    // The export log keeps how many the list named, not the ids.
    const logged = await asSystem((sql) =>
      sql.query<{ filters: unknown }>("select filters from public.export_log where exported_by = $1 order by exported_at desc limit 1", [ADMISSIONS.id]),
    )
    expect(logged.rows[0].filters).toEqual({ lead_count: 3 })
  })

  test("refuses the list with any other filter, or an id that isn't one", async () => {
    const as = await signedIn(ADMISSIONS)
    const withStatus = await as.rpc("export_leads", { filters: { lead_ids: [randomUUID()], status: "Applied" }, columns: ["admission_number"] })
    expect(withStatus.error?.message).toBe("invalid")
    const notAnId = await as.rpc("export_leads", { filters: { lead_ids: ["not-an-id"] }, columns: ["admission_number"] })
    expect(notAnId.error?.message).toBe("invalid")
    const empty = await as.rpc("export_leads", { filters: { lead_ids: [randomUUID(), null] }, columns: ["admission_number"] })
    expect(empty.error?.message).toBe("invalid")
  })
})

// School split (ADR 0011, 4): Assign offers only people who see the
// applicant's school, and a class change into a school its assignee doesn't
// see removes the assignee.
describe("the school split", () => {
  // In class order, as the database lists them.
  async function classesOf(...schools: string[]): Promise<string[]> {
    return asSystem(async (sql) => {
      const { rows } = await sql.query<{ classes: string[] }>(
        "select array_agg(c::text order by c) as classes from unnest(enum_range(null::public.lead_class)) c where public.school_of_class(c) = any ($1::text[])",
        [schools],
      )
      return rows[0].classes
    })
  }

  // A head on both schools managing a primary, a secondary and a two-school role.
  async function schools(headPermissions = ["leads.view", "leads.assign"]) {
    const head = await createThrowawayStaff(headPermissions)
    const primary = await createThrowawayStaff(["leads.view", "school.primary"])
    const secondary = await createThrowawayStaff(["leads.view", "school.secondary"])
    const both = await createThrowawayStaff(["leads.view"])
    await asSystem((sql) =>
      sql.query(
        "insert into public.role_managed_roles (role_id, managed_role_id) select $1, unnest($2::uuid[])",
        [head.roleId, [primary.roleId, secondary.roleId, both.roleId]],
      ),
    )
    return { head, primary, secondary, both }
  }

  test("lists each person with the classes, of the assigner's, their role sees, and no one who sees none", async () => {
    const primaryClasses = await classesOf("primary")
    const secondaryClasses = await classesOf("secondary")
    const { head, primary, secondary, both } = await schools()
    const listed = await listAssignableStaff(await signedIn(head))
    const classes = new Map(listed.ok ? listed.data.map((each) => [each.id, each.classes]) : [])
    expect(classes.get(primary.id)).toEqual(primaryClasses)
    expect(classes.get(secondary.id)).toEqual(secondaryClasses)
    expect(classes.get(both.id)).toEqual(await classesOf("primary", "secondary"))

    // A primary-only head: the two-school person sees only primary classes
    // with them, and the secondary-only one isn't offered.
    const primaryHead = await schools(["leads.view", "leads.assign", "school.primary"])
    const narrowed = await listAssignableStaff(await signedIn(primaryHead.head))
    const narrowedClasses = new Map(narrowed.ok ? narrowed.data.map((each) => [each.id, each.classes]) : [])
    expect(narrowedClasses.get(primaryHead.both.id)).toEqual(primaryClasses)
    expect(narrowedClasses.get(primaryHead.primary.id)).toEqual(primaryClasses)
    expect(narrowedClasses.has(primaryHead.secondary.id)).toBe(false)
  })

  test("refuses someone whose role doesn't see the applicant's class", async () => {
    const { head, primary, secondary, both } = await schools()
    const leadId = await applicant()
    const as = await signedIn(head)
    expect(await assignApplicant(as, leadId, secondary.id)).toEqual({ ok: false, error: "not-assignable" })
    expect(await assignApplicant(as, leadId, primary.id)).toEqual({ ok: true, data: { changed: true } })
    expect(await assignApplicant(as, leadId, both.id)).toEqual({ ok: true, data: { changed: true } })
  })

  test("a class change into a school the assignee doesn't see removes the assignee, logged as a removal", async () => {
    const { head, primary, both } = await schools()
    const leaving = await applicant()
    const staying = await applicant()
    const within = await applicant()
    const as = await signedIn(head)
    expect(await assignApplicant(as, leaving, primary.id)).toEqual({ ok: true, data: { changed: true } })
    expect(await assignApplicant(as, staying, both.id)).toEqual({ ok: true, data: { changed: true } })
    expect(await assignApplicant(as, within, primary.id)).toEqual({ ok: true, data: { changed: true } })

    await asSystem(async (sql) => {
      await sql.query("update public.leads set class_name = 'FORM 1' where id = any ($1::uuid[])", [[leaving, staying]])
      await sql.query("update public.leads set class_name = 'STD 4' where id = $1", [within])
    })

    const admin = await signedIn(SUPER_ADMIN)
    expect(await getApplicantAssignee(admin, leaving)).toEqual({ ok: true, data: null })
    expect(await getApplicantAssignee(admin, staying)).toMatchObject({ ok: true, data: { id: both.id } })
    expect(await getApplicantAssignee(admin, within)).toMatchObject({ ok: true, data: { id: primary.id } })

    const history = await getLeadHistory(await signedIn(SUPER_ADMIN), leaving)
    const assigned = history.ok ? history.data.entries.filter((entry) => entry.action === "applicant_assigned") : []
    expect(assigned.map((entry) => Object.fromEntries(entry.changes.map((c) => [c.field, c.to])))).toEqual([
      { assignee: null, previous: primary.name },
      { assignee: primary.name, previous: null },
    ])
    const untouched = await getLeadHistory(await signedIn(SUPER_ADMIN), staying)
    expect(untouched.ok && untouched.data.entries.filter((entry) => entry.action === "applicant_assigned")).toHaveLength(1)
  })

  test("a staff member without leads.assign moves the student; the removal is theirs", async () => {
    const { head, primary } = await schools()
    const editor = await createThrowawayStaff(["leads.view", "leads.edit"])
    const leadId = await applicant()
    expect(await assignApplicant(await signedIn(head), leadId, primary.id)).toEqual({ ok: true, data: { changed: true } })

    expect(await updateLeadDetails(await signedIn(editor), leadId, { className: "FORM 1" })).toEqual({ ok: true, data: { assigneeCleared: primary.name } })

    const admin = await signedIn(SUPER_ADMIN)
    expect(await getApplicantAssignee(admin, leadId)).toEqual({ ok: true, data: null })
    const history = await getLeadHistory(admin, leadId)
    const removal = history.ok ? history.data.entries.find((entry) => entry.action === "applicant_assigned" && entry.changes.some((c) => c.field === "assignee" && c.to === null)) : undefined
    expect(removal?.actor).toBe(editor.name)
  })

  test("a move within the assignee's school keeps them, and the save says nobody was removed", async () => {
    const { head, primary } = await schools()
    const leadId = await applicant()
    expect(await assignApplicant(await signedIn(head), leadId, primary.id)).toEqual({ ok: true, data: { changed: true } })

    expect(await updateLeadDetails(await signedIn(SUPER_ADMIN), leadId, { className: "STD 4" })).toEqual({ ok: true, data: { assigneeCleared: null } })
    expect(await getApplicantAssignee(await signedIn(SUPER_ADMIN), leadId)).toMatchObject({ ok: true, data: { id: primary.id } })
  })

  test("an inactive assignee, who sees no class, is removed even on a move within the school", async () => {
    const { head, primary } = await schools()
    const leadId = await applicant()
    expect(await assignApplicant(await signedIn(head), leadId, primary.id)).toEqual({ ok: true, data: { changed: true } })
    await asSystem((sql) => sql.query("update public.staff_members set active = false where id = $1", [primary.id]))

    expect(await updateLeadDetails(await signedIn(SUPER_ADMIN), leadId, { className: "STD 4" })).toEqual({ ok: true, data: { assigneeCleared: primary.name } })
    expect(await getApplicantAssignee(await signedIn(SUPER_ADMIN), leadId)).toEqual({ ok: true, data: null })
  })
})
