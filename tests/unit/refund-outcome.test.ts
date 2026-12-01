import { describe, expect, it } from "vitest"

import { refundAmountHint, refundClosedText, refundRefusal, refundStepText } from "@/app/staff/applicants/[id]/refund-outcome"
import type { RefundError } from "@/lib/services/school-fee-refunds"

// The words of Record a refund (#590, prototype Seat Map Build 2 v3, "Lost
// seat and refund").

describe("refundStepText", () => {
  // 2 Dec, 08:00 in Tanzania
  const lost = { className: "FORM 1" as const, stream: { label: "C", takes: "Boys" as const }, lostAt: "2026-12-02T05:00:00Z" }

  it("says where and when the seat was lost, and that the parent wants the money back when the latest call says so", () => {
    expect(refundStepText({ ...lost, wantsRefund: true })).toBe(
      "Lost the seat in FORM 1 C (Boys) on 2 Dec. The parent wants the money back.",
    )
  })

  it("stays plain when the latest call says something else, or can't be read", () => {
    expect(refundStepText({ ...lost, wantsRefund: false })).toBe("Lost the seat in FORM 1 C (Boys) on 2 Dec.")
    expect(refundStepText({ ...lost, wantsRefund: null })).toBe("Lost the seat in FORM 1 C (Boys) on 2 Dec.")
  })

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

describe("refundAmountHint", () => {
  it("names what the family paid", () => {
    expect(refundAmountHint(1_250_000)).toBe("Up to TZS 1,250,000, what the family paid.")
  })
})

describe("refundRefusal", () => {
  const codes: RefundError[] = [
    "amount_not_positive",
    "amount_not_whole",
    "amount_too_large",
    "over_total_paid",
    "date_missing",
    "date_in_future",
    "note_too_long",
    "no_lost_seat",
    "lead_closed",
    "request_reused",
    "forbidden",
    "not_found",
    "unavailable",
  ]

  it("explains every refusal in a plain sentence that never shows the code", () => {
    for (const code of codes) {
      const refusal = refundRefusal(code, "recorded")
      expect(refusal.status, code).toBe("refused")
      expect(refusal.message, code).not.toContain(code)
      expect(refusal.message, code).toMatch(/\.$/)
    }
    // Too large and over what was paid say the same: no refund is more than the family paid.
    expect(refundRefusal("amount_too_large", "recorded").message).toBe(refundRefusal("over_total_paid", "recorded").message)
    expect(new Set(codes.map((code) => refundRefusal(code, "recorded").message)).size).toBe(codes.length - 1)
  })

  it("marks the field each input refusal is about", () => {
    expect(refundRefusal("over_total_paid", "checked").field).toBe("amount")
    expect(refundRefusal("amount_not_whole", "checked").field).toBe("amount")
    expect(refundRefusal("date_in_future", "checked").field).toBe("refunded_on")
    expect(refundRefusal("note_too_long", "checked").field).toBe("note")
    expect(refundRefusal("no_lost_seat", "checked").field).toBeNull()
  })

  it("says whether checking or recording failed when the database is out of reach", () => {
    expect(refundRefusal("unavailable", "checked").message).toBe("The refund could not be checked. Nothing was saved. Try again in a moment.")
    expect(refundRefusal("unavailable", "recorded").message).toBe("The refund could not be recorded. Nothing was saved. Try again in a moment.")
  })
})
