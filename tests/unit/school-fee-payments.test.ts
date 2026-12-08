import { describe, expect, it } from "vitest"
import { recordedPaymentOutcome } from "@/app/staff/applicants/[id]/payment-outcome"

describe("recordedPaymentOutcome", () => {
  it("states the new Total paid and Seat priority", () => {
    expect(recordedPaymentOutcome({ paymentId: "p", totalPaid: 1_100_000, priority: "First instalment" })).toEqual({
      status: "recorded",
      message: "Payment recorded. Total paid is TZS 1,100,000. Seat priority: First instalment.",
    })
    expect(recordedPaymentOutcome({ paymentId: "p", totalPaid: 5_000, priority: null })).toEqual({
      status: "recorded",
      message: "Payment recorded. Total paid is TZS 5,000. No Seat priority yet.",
    })
  })
})
