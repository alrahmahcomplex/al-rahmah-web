import { describe, expect, it } from "vitest"

import {
  deletedHolderLabel,
  givesDiscount,
  referralFeeLine,
  referralLookupNote,
  usableCode,
} from "@/app/staff/applicants/[id]/referral-outcome"
import type { FoundDiscountCode } from "@/lib/services/referral"

function agentCode(over: Partial<FoundDiscountCode>): FoundDiscountCode {
  return {
    kind: "agent",
    code: "BJN-402",
    holderName: "Baraka Juma Njoroge",
    state: "approved",
    amountOff: 10000,
    agentId: "a9e00000-0000-4000-8000-000000000402",
    promoCodeId: null,
    ...over,
  }
}

function promoCode(over: Partial<FoundDiscountCode>): FoundDiscountCode {
  return {
    kind: "promo",
    code: "INSTA26",
    holderName: "Instagram ad",
    state: "active",
    amountOff: 25000,
    agentId: null,
    promoCodeId: "9a000000-0000-4000-8000-000000000026",
    ...over,
  }
}

describe("the Referral code panel's words", () => {

  it("shows the expected fee while the current interview fee is unpaid or there is no interview", () => {
    const referral = { amount: 40000, discountApplied: true, state: "approved" as const, amountOff: 10000 }
    const expected = { label: "Expected interview fee", amount: "TZS 40,000", note: "includes TZS 10,000 discount", pending: false }
    expect(referralFeeLine(referral, null)).toEqual(expected)
    expect(referralFeeLine(referral, { feeStatus: "Not Paid", amount: 40000, discountApplied: true })).toEqual(expected)
    expect(referralFeeLine({ amount: 50000, discountApplied: false, state: "pending" }, null)).toEqual({
      label: "Expected interview fee",
      amount: "TZS 50,000",
      note: null,
      pending: true,
    })
  })

  it("shows the amount locked when the current interview fee was Paid, not the live expected fee", () => {
    const referral = { amount: 40000, discountApplied: true, state: "pending" as const }
    expect(referralFeeLine(referral, { feeStatus: "Paid", amount: 30000, discountApplied: false })).toEqual({
      label: "Interview fee paid",
      amount: "TZS 30,000",
      note: null,
      pending: false,
    })
    expect(referralFeeLine(referral, { feeStatus: "Paid", amount: 20000, discountApplied: true })).toEqual({
      label: "Interview fee paid",
      amount: "TZS 20,000",
      note: "includes the Referral code discount",
      pending: false,
    })
  })

  it("says the code is switched off, and since when, on a fee not yet Paid", () => {
    const referral = { amount: 50000, discountApplied: false, state: "switched_off" as const, switchedOffAt: "2026-11-04T06:30:00Z" }
    expect(referralFeeLine(referral, null)).toEqual({
      label: "Expected interview fee",
      amount: "TZS 50,000",
      note: "No discount: code switched off on 4 Nov 2026",
      pending: false,
    })
    // A Paid fee keeps its locked amount, and says nothing of the switch-off.
    expect(referralFeeLine(referral, { feeStatus: "Paid", amount: 40000, discountApplied: true })).toEqual({
      label: "Interview fee paid",
      amount: "TZS 40,000",
      note: "includes the Referral code discount",
      pending: false,
    })
  })

  it("says a Promo code's own amount, and nothing of an agent, on a fee not yet Paid", () => {
    const promo = { amount: 25000, discountApplied: true, state: "approved" as const, kind: "promo" as const, discountState: "active" as const, amountOff: 25000 }
    expect(referralFeeLine(promo, null)).toEqual({
      label: "Expected interview fee",
      amount: "TZS 25,000",
      note: "includes TZS 25,000 discount",
      pending: false,
    })
    const paused = { ...promo, amount: 50000, discountApplied: false, state: "switched_off" as const, discountState: "paused" as const, amountOff: 0 }
    expect(referralFeeLine(paused, null).note).toBe("No discount: Promo code paused")
    expect(referralFeeLine({ ...paused, discountState: "expired" as const }, null).note).toBe("No discount: Promo code expired")
    expect(referralFeeLine({ ...paused, discountState: "ended" as const }, null).note).toBe("No discount: Promo code ended")
  })

  it("keeps the discount of a code whose agent or Promo code was deleted (#644)", () => {
    const kept = { amount: 25000, discountApplied: true, state: "approved" as const, kind: "promo" as const, discountState: "deleted" as const, amountOff: 25000 }
    expect(referralFeeLine(kept, null).note).toBe("includes TZS 25,000 discount")
    expect(deletedHolderLabel("promo")).toBe("Promo code deleted")
    expect(deletedHolderLabel("agent")).toBe("Agent deleted")
    const typed = { status: "found" as const, code: agentCode({ code: "SAL-014", holderName: "SALIM ALI", state: "deleted", amountOff: 10000 }) }
    expect(referralLookupNote(typed)).toBe("SAL-014 · agent deleted")
    expect(usableCode(typed)).toBeNull()
  })

  it("says why an application sent before the Promo code was created gets nothing (#471)", () => {
    const early = {
      amount: 50000,
      discountApplied: false,
      state: "approved" as const,
      kind: "promo" as const,
      discountState: "active" as const,
      amountOff: 0,
      sentBeforeCode: true,
    }
    expect(referralFeeLine(early, null).note).toBe("No discount: application sent before the Promo code was created")
    // Whatever the state: it never gets the discount.
    expect(referralFeeLine({ ...early, state: "switched_off" as const, discountState: "paused" as const }, null).note).toBe(
      "No discount: application sent before the Promo code was created",
    )
    // Once Paid, the panel says what was paid.
    expect(referralFeeLine(early, { feeStatus: "Paid", amount: 50000, discountApplied: false }).note).toBeNull()
  })

  it("takes any code but a retired agent record's", () => {
    expect(usableCode({ status: "found", code: promoCode({ state: "paused", amountOff: 0 }) })?.code).toBe("INSTA26")
    expect(usableCode({ status: "found", code: agentCode({ state: "pending", amountOff: 0 }) })?.code).toBe("BJN-402")
    expect(usableCode({ status: "found", code: agentCode({ state: "retired", amountOff: 0 }) })).toBeNull()
    expect(usableCode({ status: "none" })).toBeNull()
    expect(referralLookupNote({ status: "found", code: agentCode({ state: "retired", amountOff: 0 }) })).toBe(
      "This code belongs to a retired Marketing Agent record, so it can't be used.",
    )
    expect(givesDiscount({ status: "found", code: promoCode({}) })).toBe(true)
    expect(givesDiscount({ status: "found", code: promoCode({ state: "paused", amountOff: 0 }) })).toBe(false)
  })
})
