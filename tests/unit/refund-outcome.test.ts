import { describe, expect, it } from "vitest"

import { refundClosedText, refundRefusal, refundRequest, refundStepText } from "@/app/staff/applicants/[id]/refund-outcome"

// The words of Record a refund (#590, prototype Seat Map Build 2 v3, "Lost
// seat and refund").

describe("refundStepText", () => {
  // 2 Dec, 08:00 in Tanzania
  const lost = { className: "FORM 1" as const, stream: { label: "C", takes: "Boys" as const }, lostAt: "2026-12-02T05:00:00Z" }

  it("names the day in Tanzania, not in UTC", () => {
    // 1 Dec, 22:30 UTC is 2 Dec, 01:30 in Tanzania.
    expect(refundStepText({ ...lost, lostAt: "2026-12-01T22:30:00Z", wantsRefund: false })).toBe(
      "Lost the seat in FORM 1 C (Boys) on 2 Dec.",
    )
  })
})

describe("refundClosedText", () => {
  it("names the refund and the day it was recorded, in Tanzania", () => {
    expect(refundClosedText({ amount: 200_000, recordedAt: "2026-12-01T22:30:00Z" })).toBe(
      "Declined, No seat available. Refund of TZS 200,000 recorded on 2 Dec 2026.",
    )
  })
})

describe("refundRefusal", () => {

  it("asks for Confirm again when a recording's answer is lost, since the refund may have been recorded", () => {
    expect(refundRefusal("unavailable", "checked")).toEqual({
      status: "refused",
      field: null,
      message: "The refund could not be checked. Nothing was saved. Try again in a moment.",
    })
    expect(refundRefusal("unavailable", "recorded")).toEqual({
      status: "refused",
      field: null,
      message: "The refund could not be confirmed. Check your connection and press Confirm the refund again; it won't be recorded twice.",
      retry: true,
    })
    // Every other refusal is an answer: nothing was recorded.
    expect(refundRefusal("over_total_paid", "recorded").retry).toBeUndefined()
    expect(refundRefusal("lead_closed", "recorded").retry).toBeUndefined()
  })
})

describe("refundRequest", () => {
  const input = { amount: 200_000, refundedOn: "2026-12-01", note: "Cash." }
  let made = 0
  const newId = () => `id-${++made}`

  it("keeps the id while the details are the same, so a retry hands back the refund already recorded", () => {
    const first = refundRequest(null, input, newId)
    expect(refundRequest(first, { ...input }, newId)).toBe(first)
  })

  it("makes a new id for other details", () => {
    const first = refundRequest(null, input, newId)
    expect(refundRequest(first, { ...input, amount: 100_000 }, newId).id).not.toBe(first.id)
    expect(refundRequest(first, { ...input, refundedOn: "2026-11-30" }, newId).id).not.toBe(first.id)
    expect(refundRequest(first, { ...input, note: null }, newId).id).not.toBe(first.id)
  })
})
