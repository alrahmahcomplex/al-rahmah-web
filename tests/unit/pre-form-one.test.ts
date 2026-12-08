import { describe, expect, it } from "vitest"
import { paymentRefusal, recordedPaymentOutcome } from "@/app/staff/applicants/[id]/payment-outcome"
import { PAYMENT_TYPE_NAMES } from "@/lib/services/school-fee-payments"
const PAYMENT = "33333333-3333-4333-8333-333333333333"

describe("a Pre-Form One fee payment", () => {
  it("is named, refused without the tick on a FORM 1 lead, and confirmed without the School fee", () => {
    expect(PAYMENT_TYPE_NAMES.pre_form_one_fee).toBe("Pre-Form One fee")
    expect(paymentRefusal("not_pre_form_one", "checked")).toMatchObject({
      field: "type",
      message: expect.stringContaining("Pre-Form One programme is selected on a FORM 1 applicant"),
    })
    expect(recordedPaymentOutcome({ paymentId: PAYMENT, totalPaid: 300_000, priority: "Deposit" }, "pre_form_one_fee")).toEqual({
      status: "recorded",
      message: "Pre-Form One fee recorded. It doesn't count toward the School fee or Seat priority.",
    })
    expect(recordedPaymentOutcome({ paymentId: PAYMENT, totalPaid: 300_000, priority: "Deposit" }, "initial_deposit")).toEqual({
      status: "recorded",
      message: "Payment recorded. Total paid is TZS 300,000. Seat priority: Deposit.",
    })
  })
})
