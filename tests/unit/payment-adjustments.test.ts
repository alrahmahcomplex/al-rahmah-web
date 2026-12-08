import { describe, expect, it } from "vitest"

import { adjustmentRefusal } from "@/app/staff/applicants/[id]/adjustment-outcome"
import { adjustPayment, VOID_REASON } from "@/lib/services/payment-adjustments"

describe("adjustPayment", () => {
  it("passes on the refusal of an adjustment that would bring what was paid below the refunds (#590)", async () => {
    const supabase = { rpc: async () => ({ data: null, error: { message: "below_refunds", details: '{"refunded": 200000}' } }) }
    const adjusted = await adjustPayment(
      supabase as never,
      "payment-1",
      { reason: VOID_REASON, void: true, note: null },
      "0c5e8e0e-5d35-4a59-8f3b-7a9c1b3c2d11",
    )
    expect(adjusted).toEqual({ ok: false, error: "below_refunds" })
    expect(adjustmentRefusal("below_refunds")).toEqual({
      status: "refused",
      field: null,
      message: "This would bring what the family paid below what was refunded to them. Check the refund on this application first.",
    })
  })
})
