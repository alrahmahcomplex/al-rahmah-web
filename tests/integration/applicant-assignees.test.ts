import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { assignApplicant, getApplicantAssignee, listAssignableStaff } from "@/lib/services/applicant-assignees"
import { getLeadHistory } from "@/lib/services/audit"
import { markLead } from "@/lib/services/lead-closure"
import { createLead } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, signedIn } from "../support/db"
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
})

describe("assigning", () => {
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
})

// School split (ADR 0011, 4): Assign offers only people who see the
// applicant's school, and a class change into a school its assignee doesn't
// see removes the assignee.
describe("the school split", () => {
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
})
