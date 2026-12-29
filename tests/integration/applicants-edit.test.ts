import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test, vi } from "vitest"

const session = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }))

import { saveApplicantCells } from "@/app/staff/applicants/edit-actions"
import { saveInterviewCells } from "@/app/staff/interviews/edit-actions"
import { readNameDetails, readSaveCheck } from "@/app/staff/student-cells/read-actions"
import type { Permission } from "@/lib/permissions"
import { tanzaniaToday } from "@/lib/school-calendar"
import { assignApplicant } from "@/lib/services/applicant-assignees"
import { changeFollowUpDate, recordFollowUp, scheduleFollowUp, type RecordOutcome } from "@/lib/services/follow-ups"
import { getCellChange, type LeadCellChange } from "@/lib/services/lead-cells"

import { asSystem, createThrowawayStaff, signedIn } from "../support/db"
import { leadWithCode } from "../support/discount-codes"

// The Applicants table's own save (#820), on the person's own session against
// local Supabase. save_lead_cells' rules are lead-cells.test.ts's; here is what
// this page may send, and for whom. No student below has an interview.

const signInWith = async (...permissions: Permission[]) => {
  session.client = (await signedIn(await createThrowawayStaff(permissions))) satisfies SupabaseClient
}
const stored = (id: string) =>
  asSystem(async (sql) => (await sql.query("select class_name::text, day_or_boarding::text, gender::text from public.leads where id = $1", [id])).rows[0] as { class_name: string; day_or_boarding: string; gender: string | null })
const studentIn = async (className: string) => {
  const id = await leadWithCode(null)
  await asSystem(async (sql) => {
    await sql.query("select public.set_audit_actor('system')")
    await sql.query("update public.leads set class_name = $2 where id = $1", [id, className])
    const { rowCount } = await sql.query("select 1 from public.interviews where lead = $1", [id])
    expect(rowCount).toBe(0)
  })
  return id
}
const saving = (id: string, ...changes: LeadCellChange[]) => saveApplicantCells([{ rowId: id, leadId: id, interviewId: null, changes }])

describe("saving the Applicants table's cells", () => {
  test("changes Class, Day or boarding and Gender of a student with no interview on record", async () => {
    const id = await studentIn("STD 2")
    const before = await stored(id)
    await signInWith("leads.view", "leads.edit", "school.primary")
    const boarding = before.day_or_boarding === "Day" ? "Boarding" : "Day"
    const saved = await saving(
      id,
      { field: "gender", from: before.gender as "Boy" | null, to: "Girl" },
      { field: "day_or_boarding", from: before.day_or_boarding as "Day", to: boarding },
      { field: "class_name", from: "STD 2", to: "STD 3" },
    )
    expect(saved).toMatchObject({ ok: true, rows: [{ rowId: id, status: "done", cells: [{ outcome: "saved" }, { outcome: "saved" }, { outcome: "saved" }] }] })
    expect(await stored(id)).toEqual({ class_name: "STD 3", day_or_boarding: boarding, gender: "Girl" })
  })

  test("refuses a student in a class the caller can't see, and tells them nothing of the student", async () => {
    const id = await studentIn("FORM 1")
    const before = await stored(id)
    await signInWith("leads.view", "leads.edit", "school.primary")
    expect(await saving(id, { field: "class_name", from: "FORM 1", to: "STD 3" })).toEqual({ ok: true, rows: [{ rowId: id, status: "refused", reason: "no_access" }] })
    expect(await stored(id)).toEqual(before)
    expect(await readSaveCheck([{ rowId: id, leadId: id, className: "STD 3", dayOrBoarding: null, seat: true, gender: "Boy" }])).toEqual([{ rowId: id, fee: null, assigneeCleared: null, seat: null }])
    expect(await readNameDetails(id)).toMatchObject({ ok: false })
  })

  test("refuses staff without leads.edit, and an interview's cell from anyone", async () => {
    const id = await studentIn("STD 2")
    const before = await stored(id)
    await signInWith("leads.view", "interviews.record", "school.primary")
    expect(await saving(id, { field: "class_name", from: "STD 2", to: "STD 3" })).toEqual({ ok: false, reason: "forbidden" })
    await signInWith("leads.view", "leads.edit", "interviews.record", "school.primary")
    expect(await saving(id, { field: "result", from: null, to: "Passed" })).toEqual({ ok: false, reason: "not_read" })
    expect(await stored(id)).toEqual(before)
  })
})

// Assignee and Follow-up (#821): the sheet's own rules, through the table's save.
describe("changing Assignee and Follow-up", () => {
  const inDays = (days: number) => tanzaniaToday(new Date(Date.now() + days * 24 * 60 * 60 * 1000))
  type Staff = Awaited<ReturnType<typeof createThrowawayStaff>>
  let head: Staff
  let primary: Staff
  let secondary: Staff
  let both: Staff
  beforeAll(async () => {
    ;[head, primary, secondary, both] = await Promise.all([
      createThrowawayStaff(["leads.view", "leads.edit", "leads.assign", "follow_ups.record"]),
      createThrowawayStaff(["leads.view", "school.primary"]),
      createThrowawayStaff(["leads.view", "school.secondary"]),
      createThrowawayStaff(["leads.view"]),
    ])
    await manages(head, primary, secondary, both)
  })
  // A role has one manager at most, so nobody else here manages the head's staff.
  const manages = (person: Staff, ...theirs: Staff[]) =>
    asSystem((sql) => sql.query("insert into public.role_managed_roles (role_id, managed_role_id) select $1, unnest($2::uuid[])", [person.roleId, theirs.map((staff) => staff.roleId)]))
  const as = async (person: Staff) => {
    const client = (await signedIn(person)) satisfies SupabaseClient
    session.client = client
    return client
  }

  const assigneeOf = (id: string) => asSystem(async (sql) => ((await sql.query("select staff_id from public.applicant_assignees where lead_id = $1", [id])).rows[0]?.staff_id ?? null) as string | null)
  const plansOf = (id: string) =>
    asSystem(
      async (sql) =>
        (await sql.query("select id, due_on::text, replaces_id, change_reason, replaced_due_on::text, note from public.follow_ups where lead_id = $1 order by created_at", [id])).rows as {
          id: string
          due_on: string
          replaces_id: string | null
          change_reason: string | null
          replaced_due_on: string | null
          note: string | null
        }[],
    )
  // The student's Activity log since it was made, without what differs from one student to the next.
  const logOf = (id: string) =>
    asSystem(
      async (sql) =>
        (
          await sql.query(
            `select action, table_name, scope, actor_kind, actor_staff_id, old_values, new_values - array['id', 'lead_id', 'replaces_id', 'created_at'] as new_values
             from public.audit_log where lead_id = $1 and (action = 'applicant_assigned' or table_name = 'follow_ups') order by id`,
            [id],
          )
        ).rows,
    )
  const cellsOf = async (saved: ReturnType<typeof saving>): Promise<Record<string, object>> => {
    const answer = await saved
    if (!answer.ok || answer.rows[0].status !== "done") throw new Error(`not saved: ${JSON.stringify(answer)}`)
    return Object.fromEntries(answer.rows[0].cells.map(({ field, ...cell }) => [field, cell]))
  }
  const SAVED = { outcome: "saved" }
  const refused = (code: string, reason?: string) => ({ outcome: "refused", code, ...(reason ? { reason } : {}) })

  test("saves both as the sheet does: a first date with no reason, then one that replaces it with the reason, and the same Activity log", async () => {
    const [table, sheet] = [await studentIn("STD 2"), await studentIn("STD 2")]
    const client = await as(head)
    expect(await cellsOf(saving(table, { field: "assignee", from: null, to: primary.id }, { field: "follow_up_on", from: null, to: inDays(3) }))).toEqual({ assignee: SAVED, follow_up_on: SAVED })
    expect(await cellsOf(saving(table, { field: "assignee", from: primary.id, to: both.id }, { field: "follow_up_on", from: inDays(3), to: inDays(9), reason: "  The family travels. " }))).toEqual({ assignee: SAVED, follow_up_on: SAVED })
    expect(await cellsOf(saving(table, { field: "assignee", from: both.id, to: null }))).toEqual({ assignee: SAVED })

    expect(await assigneeOf(table)).toBeNull()
    const plans = await plansOf(table)
    expect(plans).toEqual([
      expect.objectContaining({ due_on: inDays(3), replaces_id: null, change_reason: null, note: null }),
      expect.objectContaining({ due_on: inDays(9), replaces_id: plans[0].id, change_reason: "The family travels.", replaced_due_on: inDays(3) }),
    ])

    await assignApplicant(client, sheet, primary.id)
    const first = await scheduleFollowUp(client, sheet, { dueOn: inDays(3) })
    if (!first.ok) throw new Error("setup failed")
    await assignApplicant(client, sheet, both.id)
    await changeFollowUpDate(client, first.data.followUpId, { dueOn: inDays(9), reason: "The family travels." })
    await assignApplicant(client, sheet, null)
    const log = await logOf(table)
    expect(log).toHaveLength(5)
    expect(log).toEqual(await logOf(sheet))
  })

  test("a new assignee is judged by the class the same save gives", async () => {
    const [moved, kept] = [await studentIn("STD 2"), await studentIn("STD 2")]
    const client = await as(head)
    for (const id of [moved, kept]) await assignApplicant(client, id, primary.id)
    const toForm = { field: "class_name", from: "STD 2", to: "FORM 1" } as const
    // The secondary school's staff can take a student only once they are there.
    expect(await cellsOf(saving(kept, { field: "assignee", from: primary.id, to: secondary.id }))).toEqual({ assignee: refused("invalid", "not_assignable") })
    expect(await assigneeOf(kept)).toBe(primary.id)
    expect(await cellsOf(saving(moved, { field: "assignee", from: primary.id, to: secondary.id }, toForm))).toEqual({ assignee: SAVED, class_name: SAVED })
    expect(await assigneeOf(moved)).toBe(secondary.id)
    // The class moves and the new one, who can't see it, is refused; the old one sees both schools and stays.
    await assignApplicant(client, kept, both.id)
    expect(await cellsOf(saving(kept, toForm, { field: "assignee", from: both.id, to: primary.id }))).toEqual({ class_name: SAVED, assignee: refused("invalid", "not_assignable") })
    expect(await stored(kept)).toMatchObject({ class_name: "FORM 1" })
    expect(await assigneeOf(kept)).toBe(both.id)
  })

  test("refuses a cell someone changed since, and says who, when and what it says now", async () => {
    const id = await studentIn("STD 2")
    const colleague = await createThrowawayStaff(["leads.view", "leads.assign", "leads.decline", "follow_ups.record"])
    const clerk = await createThrowawayStaff(["leads.view"])
    await manages(colleague, clerk)
    const theirs = await signedIn(colleague)
    expect((await assignApplicant(theirs, id, clerk.id)).ok).toBe(true)
    const first = await scheduleFollowUp(theirs, id, { dueOn: inDays(5) })
    if (!first.ok) throw new Error("setup failed")
    await as(head)
    const changedBy = { staffName: colleague.name, changedAt: expect.any(String) }
    // The screen showed none of either: a first date never turns into a change of theirs, even with a reason.
    expect(await cellsOf(saving(id, { field: "assignee", from: null, to: primary.id }, { field: "follow_up_on", from: null, to: inDays(6), reason: "Moved." }))).toEqual({
      assignee: { ...refused("stale"), now: clerk.name, changedBy },
      follow_up_on: { ...refused("stale"), now: inDays(5), changedBy },
    })
    await changeFollowUpDate(theirs, first.data.followUpId, { dueOn: inDays(7), reason: "Asked for it." })
    expect(await cellsOf(saving(id, { field: "follow_up_on", from: inDays(5), to: inDays(6), reason: "Moved." }))).toEqual({ follow_up_on: { ...refused("stale"), now: inDays(7), changedBy } })
    expect(await assigneeOf(id)).toBe(clerk.id)
    expect((await plansOf(id)).map((plan) => plan.due_on)).toEqual([inDays(5), inDays(7)])

    // A contact changes the cell too: to the next date it plans, or to none.
    const contact = async (outcome: RecordOutcome) => {
      const open = (await plansOf(id)).at(-1)!
      const recorded = await recordFollowUp(theirs, id, { followUpId: open.id, comment: "Called the family.", method: "Phone call", contactedBy: colleague.id, contactedAt: new Date().toISOString(), outcome })
      expect(recorded).toMatchObject({ ok: true })
      return getCellChange(theirs, id, null, "follow_up_on")
    }
    expect(await contact({ kind: "next_date", dueOn: inDays(4) })).toMatchObject({ ok: true, data: { staffName: colleague.name, value: inDays(4) } })
    expect(await contact({ kind: "lead_declined", reason: "Fees or cost" })).toMatchObject({ ok: true, data: { staffName: colleague.name, value: null } })
  })

  test("refuses a new date without a reason of 3 characters, a day the sheet refuses, and an emptied one", async () => {
    const id = await studentIn("STD 2")
    await as(head)
    expect(await cellsOf(saving(id, { field: "follow_up_on", from: null, to: inDays(-1) }))).toEqual({ follow_up_on: refused("invalid", "due_on") })
    expect(await cellsOf(saving(id, { field: "follow_up_on", from: null, to: inDays(2) }))).toEqual({ follow_up_on: SAVED })
    for (const reason of [undefined, null, "", " no "]) {
      expect(await cellsOf(saving(id, { field: "follow_up_on", from: inDays(2), to: inDays(4), reason })), String(reason)).toEqual({ follow_up_on: refused("invalid", "reason") })
    }
    for (const to of [inDays(367), null, "2027-02-31"]) {
      expect(await cellsOf(saving(id, { field: "follow_up_on", from: inDays(2), to, reason: "Moved." })), String(to)).toEqual({ follow_up_on: refused("invalid", "due_on") })
    }
    expect(await plansOf(id)).toHaveLength(1)
  })

  test("each cell needs its own permission", async () => {
    const id = await studentIn("STD 2")
    const all: LeadCellChange[] = [
      { field: "class_name", from: "STD 2", to: "STD 3" },
      { field: "assignee", from: null, to: primary.id },
      { field: "follow_up_on", from: null, to: inDays(2) },
    ]
    const denied = refused("not_permitted")
    const caller = await createThrowawayStaff(["leads.view", "follow_ups.record"])
    await as(caller)
    expect(await cellsOf(saving(id, ...all))).toEqual({ class_name: denied, assignee: denied, follow_up_on: SAVED })
    const assigner = await createThrowawayStaff(["leads.view", "leads.assign"])
    const clerk = await createThrowawayStaff(["leads.view"])
    await manages(assigner, clerk)
    await as(assigner)
    expect(await cellsOf(saving(id, all[0], { field: "assignee", from: null, to: clerk.id }, { field: "follow_up_on", from: inDays(2), to: inDays(3), reason: "Moved." }))).toEqual({ class_name: denied, assignee: SAVED, follow_up_on: denied })
    expect(await stored(id)).toMatchObject({ class_name: "STD 2" })
    expect(await assigneeOf(id)).toBe(clerk.id)
    expect(await plansOf(id)).toHaveLength(1)
  })

  test("refuses a closed applicant, a student of another school, and both cells from Interviews", async () => {
    const [closed, secondaryStudent] = [await studentIn("STD 2"), await studentIn("FORM 1")]
    await asSystem((sql) => sql.query("update public.leads set closure = 'Inactive', closure_reason = 'Duplicate record' where id = $1", [closed]))
    const bothCells = (id: string) => saving(id, { field: "assignee", from: null, to: primary.id }, { field: "follow_up_on", from: null, to: inDays(2) })
    await as(head)
    expect(await cellsOf(bothCells(closed))).toEqual({ assignee: refused("closed"), follow_up_on: refused("closed") })
    const interview = "00000000-0000-4000-8000-000000000001"
    for (const change of [{ field: "assignee", from: null, to: primary.id }, { field: "follow_up_on", from: null, to: inDays(2) }] as LeadCellChange[]) {
      expect(await saveInterviewCells([{ rowId: interview, leadId: secondaryStudent, interviewId: interview, changes: [change] }])).toEqual({ ok: false, reason: "not_read" })
    }
    const primaryHead = await createThrowawayStaff(["leads.view", "leads.assign", "follow_ups.record", "school.primary"])
    await as(primaryHead)
    expect(await bothCells(secondaryStudent)).toEqual({ ok: true, rows: [{ rowId: secondaryStudent, status: "refused", reason: "no_access" }] })
    for (const id of [closed, secondaryStudent]) {
      expect(await assigneeOf(id)).toBeNull()
      expect(await plansOf(id)).toEqual([])
    }
  })
})
