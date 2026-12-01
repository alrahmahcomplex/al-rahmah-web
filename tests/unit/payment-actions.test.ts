import { beforeEach, describe, expect, it, vi } from "vitest"

// Record payment's Server Actions (#590, C2a): a review whose payment moves
// a seat never shows without what it does to the seats; Confirm sends the
// reviewed case; a retried payment says where the child sits, as the first
// attempt did. The services and the seat reads are stubbed.

const stub = vi.hoisted(() => ({
  previewPayment: vi.fn(),
  recordPayment: vi.fn(),
  seatReview: vi.fn(),
  seatRefusal: vi.fn(),
  seatBefore: vi.fn(async () => null),
  seatAfter: vi.fn(async () => null),
  getLead: vi.fn(),
  getSeatOutlook: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/lib/services/staff-auth", () => ({ requirePermission: vi.fn(async () => ({ ok: true, data: { permissions: ["payments.record"] } })) }))
vi.mock("@/lib/services/school-fee-payments", async (original) => ({
  ...(await original<typeof import("@/lib/services/school-fee-payments")>()),
  previewPayment: stub.previewPayment,
  recordPayment: stub.recordPayment,
}))
vi.mock("@/lib/services/leads", async (original) => ({ ...(await original<typeof import("@/lib/services/leads")>()), getLead: stub.getLead }))
vi.mock("@/lib/services/streams", async (original) => ({
  ...(await original<typeof import("@/lib/services/streams")>()),
  getSeatOutlook: stub.getSeatOutlook,
}))
vi.mock("@/app/staff/applicants/[id]/seat-reads", async (original) => ({
  ...(await original<typeof import("@/app/staff/applicants/[id]/seat-reads")>()),
  seatReview: stub.seatReview,
  seatRefusal: stub.seatRefusal,
  seatBefore: stub.seatBefore,
  seatAfter: stub.seatAfter,
}))

import { previewSchoolFeePayment, recordSchoolFeePayment } from "@/app/staff/applicants/[id]/payment-actions"
import { paymentRefusal } from "@/app/staff/applicants/[id]/payment-outcome"

const LEAD = "4a0f7a52-7d8c-4f5c-9a43-2f1f7f6b9b10"
const LOSER = "7b1c2d3e-4f50-4a61-8b72-9c83d4e5f601"
const REQUEST = "0c5e8e0e-5d35-4a59-8f3b-7a9c1b3c2d11"
const INPUT = { type: "initial_deposit" as const, amount: 300_000, paidOn: "2026-12-01" }
const STREAM = { id: "s", className: "KG 1" as const, label: "B", takes: "Boys" as const, seats: 1 }

function previewWith(seatCase: string) {
  stub.previewPayment.mockResolvedValue({
    ok: true,
    data: {
      schoolFee: 1_100_000,
      totalPaid: 0,
      totalPaidAfter: 300_000,
      balanceAfter: 800_000,
      priority: null,
      priorityAfter: "Deposit",
      preFormOne: { fee: null, paid: 0, paidAfter: 0, balanceAfter: null },
      seat: { case: seatCase, stream: STREAM, overBy: 1, seatedFirst: 0, heldSeat: false, loser: null },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  stub.getSeatOutlook.mockResolvedValue({ ok: true, data: { placed: { id: "s", className: "KG 1", label: "B", takes: "Boys" } } })
  stub.getLead.mockImplementation(async (_supabase: unknown, id: string) => ({
    ok: true,
    data: id === LEAD ? { studentName: "Seat Juma Ali", admissionNumber: "ADMSN-10001" } : { studentName: "Rajabu Saidi Kombo", admissionNumber: "ADMSN-62215" },
  }))
})

describe("previewSchoolFeePayment", () => {
  it("fails the review of a payment that moves a seat when what it does to the seats can't be read", async () => {
    for (const seatCase of ["orange", "over", "whole_fee"]) {
      previewWith(seatCase)
      stub.seatReview.mockResolvedValue(null)
      expect(await previewSchoolFeePayment(LEAD, INPUT)).toEqual(paymentRefusal("unavailable", "checked"))
    }
  })

  it("shows a payment that moves no seat without a seat note", async () => {
    previewWith("empty")
    stub.seatReview.mockResolvedValue(null)
    expect(await previewSchoolFeePayment(LEAD, INPUT)).toMatchObject({ status: "preview", seat: null })
  })
})

describe("recordSchoolFeePayment", () => {
  it("sends the reviewed case and child, and refuses a case it doesn't know", async () => {
    stub.recordPayment.mockResolvedValue({ ok: true, data: { paymentId: "p", totalPaid: 300_000, priority: "Deposit", seat: null } })
    await recordSchoolFeePayment(LEAD, INPUT, REQUEST, { case: "orange", loserLeadId: LOSER })
    expect(stub.recordPayment).toHaveBeenCalledWith(expect.anything(), LEAD, INPUT, REQUEST, { case: "orange", loserLeadId: LOSER })

    stub.recordPayment.mockClear()
    expect(await recordSchoolFeePayment(LEAD, INPUT, REQUEST, { case: "anything", loserLeadId: null } as never)).toEqual(
      paymentRefusal("seat_outcome_changed", "recorded"),
    )
    expect(await recordSchoolFeePayment(LEAD, INPUT, REQUEST, null as never)).toEqual(paymentRefusal("seat_outcome_changed", "recorded"))
    expect(await recordSchoolFeePayment(LEAD, INPUT, REQUEST, { case: "orange", loserLeadId: "not-a-lead" })).toEqual(
      paymentRefusal("seat_outcome_changed", "recorded"),
    )
    expect(stub.recordPayment).not.toHaveBeenCalled()
  })

  it("says where the child sits when the database hands back the plan", async () => {
    stub.recordPayment.mockResolvedValue({
      ok: true,
      data: { paymentId: "p", totalPaid: 300_000, priority: "Deposit", seat: { case: "over", stream: STREAM, overBy: 1, seatedFirst: 0, heldSeat: false, loser: null } },
    })
    expect(await recordSchoolFeePayment(LEAD, INPUT, REQUEST, { case: "over", loserLeadId: null })).toMatchObject({
      status: "recorded",
      seat: { tone: "good", title: "Deposit recorded.", text: "SEAT has a seat in KG 1 B (Boys), over its seats." },
    })
  })

  it("says the same on a retry of a payment already recorded, which hands back no plan", async () => {
    stub.recordPayment.mockResolvedValue({ ok: true, data: { paymentId: "p", totalPaid: 300_000, priority: "Deposit", seat: null } })
    expect(await recordSchoolFeePayment(LEAD, INPUT, REQUEST, { case: "over", loserLeadId: null })).toMatchObject({
      seat: { text: "SEAT has a seat in KG 1 B (Boys), over its seats." },
    })
    expect(await recordSchoolFeePayment(LEAD, INPUT, REQUEST, { case: "orange", loserLeadId: LOSER })).toMatchObject({
      seat: { text: "SEAT has a seat in KG 1 B (Boys). RAJABU SAIDI KOMBO goes to Lost seats on Follow-ups." },
    })
  })
})
