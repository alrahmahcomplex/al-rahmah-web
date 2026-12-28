import { beforeEach, expect, it, vi } from "vitest"

// What the Enrollments side sheet's action sends (#825): never the money
// without payments.view, and nothing of a student the person can't see. The
// services are stubbed; the database checks both again.

const stubs = vi.hoisted(() => ({ staff: vi.fn(), lead: vi.fn(), fee: vi.fn(), payments: vi.fn(), refunds: vi.fn() }))

vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: () => stubs.staff() }))
vi.mock("@/app/staff/applicants/[id]/lead-rows", () => ({ parentRows: () => [["Custodian", "AMINA HASSAN"], ["WhatsApp", "+255700000000"]] }))
vi.mock("@/lib/services/leads", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/services/leads")>()), getLead: () => stubs.lead() }))
vi.mock("@/lib/services/lead-fees", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/services/lead-fees")>()), getLeadFee: () => stubs.fee() }))
vi.mock("@/lib/services/school-fee-payments", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/services/school-fee-payments")>()), listPayments: () => stubs.payments() }))
vi.mock("@/lib/services/school-fee-refunds", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/services/school-fee-refunds")>()), listRefunds: () => stubs.refunds() }))

import { loadEnrollmentSheet } from "@/app/staff/enrollments/sheet-actions"

const LEAD = "11111111-1111-4111-8111-111111111111"
const signedIn = (...permissions: string[]) => stubs.staff.mockResolvedValue({ id: "s", permissions })

beforeEach(() => {
  for (const stub of Object.values(stubs)) stub.mockReset()
  stubs.lead.mockResolvedValue({ ok: true, data: {} })
  stubs.fee.mockResolvedValue({ ok: true, data: { totalPaid: 300_000 } })
  stubs.payments.mockResolvedValue({ ok: true, data: [] })
  stubs.refunds.mockResolvedValue({ ok: true, data: [] })
})

it("sends no money without payments.view, and doesn't read it", async () => {
  signedIn("leads.view", "school.primary")
  expect(await loadEnrollmentSheet(LEAD)).toEqual({ ok: true, details: { custodian: [["Custodian", "AMINA HASSAN"]], money: null } })
  for (const read of [stubs.fee, stubs.payments, stubs.refunds]) expect(read).not.toHaveBeenCalled()
})

it("sends the fee and the payments with payments.view", async () => {
  signedIn("leads.view", "school.primary", "payments.view")
  expect(await loadEnrollmentSheet(LEAD)).toMatchObject({ ok: true, details: { money: { fee: { totalPaid: 300_000 }, payments: [], refunds: [] } } })
})

it("sends nothing of a student the person can't see", async () => {
  signedIn("leads.view", "school.primary", "payments.view")
  stubs.lead.mockResolvedValue({ ok: false, error: "not-found" })
  expect(await loadEnrollmentSheet(LEAD)).toEqual({ ok: false, message: "This student could not be found." })
})

it("reads nothing without leads.view, or for an id that is none", async () => {
  signedIn("leads.view", "school.primary", "payments.view")
  expect(await loadEnrollmentSheet("12")).toEqual({ ok: false, message: "This student could not be found." })
  signedIn("agents.view", "school.primary", "payments.view")
  expect(await loadEnrollmentSheet(LEAD)).toEqual({ ok: false, message: "You don't have access to enrollments." })
  for (const read of [stubs.lead, stubs.fee, stubs.payments, stubs.refunds]) expect(read).not.toHaveBeenCalled()
})
