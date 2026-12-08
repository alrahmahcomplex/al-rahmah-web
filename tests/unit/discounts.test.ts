import { describe, expect, it } from "vitest"

import {
  canDecideDiscount,
  canRequestDiscount,
} from "@/app/staff/applicants/[id]/discount-outcome"
import { navFor } from "@/app/staff/navigation"
import { isRecordablePaymentType } from "@/lib/services/school-fee-payments"

describe("who may do what with discounts", () => {
  it("requesting needs leads.edit, deciding needs discounts.approve", () => {
    expect(canRequestDiscount(["leads.view", "leads.edit"])).toBe(true)
    expect(canRequestDiscount(["leads.view", "payments.record"])).toBe(false)
    expect(canDecideDiscount(["discounts.approve"])).toBe(true)
    expect(canDecideDiscount(["leads.view", "leads.edit"])).toBe(false)
  })

  it("shows Discount requests in the navigation to discounts.approve holders only", () => {
    const labels = (permissions: Parameters<typeof navFor>[0]) => navFor(permissions).map((entry) => entry.label)
    expect(labels(["leads.view", "discounts.approve"])).toContain("Discount requests")
    expect(labels(["leads.view", "leads.edit", "payments.view"])).not.toContain("Discount requests")
  })
})

describe("the discount kinds", () => {

  it("let Fee waived and the Pre-Form One fee be recorded", () => {
    expect(isRecordablePaymentType("fee_waived")).toBe(true)
    expect(isRecordablePaymentType("pre_form_one_fee")).toBe(true)
    expect(isRecordablePaymentType("pre_form_one")).toBe(false)
  })
})
