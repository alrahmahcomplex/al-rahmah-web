import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test, vi } from "vitest"

const session = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }))

import { saveApplicantCells } from "@/app/staff/applicants/edit-actions"
import { readNameDetails, readSaveCheck } from "@/app/staff/student-cells/read-actions"
import type { Permission } from "@/lib/permissions"
import type { LeadCellChange } from "@/lib/services/lead-cells"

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
