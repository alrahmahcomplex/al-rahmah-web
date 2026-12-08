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
