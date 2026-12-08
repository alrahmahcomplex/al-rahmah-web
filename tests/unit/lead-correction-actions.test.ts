import { beforeEach, describe, expect, it, vi } from "vitest"

// The lead record's corrections take only the fields that changed (#512): the
// Family page sends one answer at a time, so an answer it read earlier never
// overwrites a newer change. The record's forms still send every field. The
// services are stubbed.

const stubs = vi.hoisted(() => ({ allowed: vi.fn(), staff: vi.fn(), details: vi.fn(), contact: vi.fn(), school: vi.fn(), fatherAndSchool: vi.fn() }))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({ signed: "in" }) }))
vi.mock("@/lib/services/staff-auth", () => ({
  requirePermission: (...args: unknown[]) => stubs.allowed(...args),
  getStaffUser: (...args: unknown[]) => stubs.staff(...args),
}))
vi.mock("@/lib/services/leads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/leads")>()),
  updateLeadDetails: (...args: unknown[]) => stubs.details(...args),
  updateGuardianContact: (...args: unknown[]) => stubs.contact(...args),
}))
vi.mock("@/lib/services/lead-details", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/lead-details")>()),
  correctPreviousSchool: (...args: unknown[]) => stubs.school(...args),
  getLeadFatherAndSchool: (...args: unknown[]) => stubs.fatherAndSchool(...args),
}))

import { correctStudent } from "@/app/staff/applicants/[id]/actions"
import { savePreviousSchool } from "@/app/staff/applicants/[id]/sibling-actions"

const LEAD = "11111111-1111-4111-8111-111111111111"

beforeEach(() => {
  stubs.allowed.mockReset().mockResolvedValue({ ok: true, data: { id: "s", permissions: ["leads.edit"] } })
  stubs.staff.mockReset().mockResolvedValue({ ok: true, data: { id: "s", permissions: ["leads.edit"] } })
  stubs.details.mockReset().mockResolvedValue({ ok: true, data: { assigneeCleared: null } })
  stubs.contact.mockReset().mockResolvedValue({ ok: true, data: null })
  stubs.school.mockReset().mockResolvedValue({ ok: true, data: null })
  stubs.fatherAndSchool.mockReset().mockResolvedValue({
    ok: true,
    data: { fatherFullName: "JUMA SALIM MRISHO", fatherFullNameSource: "edited", previousSchool: null, lastNameFrom: "father_last", broughtBy: null },
  })
})

describe("correctStudent", () => {

  // School split (ADR 0011): a class change out of the assignee's schools says whom it removed.
  it("passes on the assignee a class change removed", async () => {
    stubs.details.mockResolvedValue({ ok: true, data: { assigneeCleared: "IDRISA MOHAMED" } })
    expect(await correctStudent(LEAD, { className: "FORM 1" })).toEqual({ status: "saved", assigneeCleared: "IDRISA MOHAMED" })
  })

  it("refuses nameParts when another staff member changed the father's name concurrently", async () => {
    stubs.fatherAndSchool.mockResolvedValueOnce({
      ok: true,
      data: { fatherFullName: "JUMA SALEM MRISHO", fatherFullNameSource: "edited", previousSchool: null, lastNameFrom: "father_last", broughtBy: null },
    })
    const outcome = await correctStudent(LEAD, {
      nameParts: { firstName: "AMINA", fatherFirst: "JUMA", fatherMiddle: "SALIM", fatherLast: "MRISHO", lastNameFrom: "father_last" },
    })
    expect(outcome).toEqual({
      status: "refused",
      field: null,
      message: "The father’s name changed since you opened this form. Reload the page and try again.",
    })
    expect(stubs.details).not.toHaveBeenCalled()
  })
})

describe("savePreviousSchool", () => {
  it("sends the canonical country for a school Outside Tanzania", async () => {
    expect(
      await savePreviousSchool(LEAD, { kind: "school", name: "  GREEN HILLS  ", type: "private", region: "Outside Tanzania", country: "  kenya " }),
    ).toEqual({ status: "saved" })
    expect(stubs.school).toHaveBeenCalledWith(expect.anything(), LEAD, {
      kind: "school",
      name: "GREEN HILLS",
      type: "private",
      region: "Outside Tanzania",
      country: "Kenya",
    })
  })

  it("refuses an unknown country, an empty country string, or a country beside a Tanzanian region", async () => {
    expect((await savePreviousSchool(LEAD, { kind: "school", name: "GREEN HILLS", type: "private", region: "Outside Tanzania", country: "Atlantis" })).status).toBe("refused")
    expect((await savePreviousSchool(LEAD, { kind: "school", name: "GREEN HILLS", type: "private", region: "Outside Tanzania", country: "" })).status).toBe("refused")
    expect((await savePreviousSchool(LEAD, { kind: "school", name: "GREEN HILLS", type: "private", region: "Arusha", country: "Kenya" })).status).toBe("refused")
    expect(stubs.school).not.toHaveBeenCalled()
  })
})
