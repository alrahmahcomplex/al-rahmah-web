import { describe, expect, it } from "vitest"

import {
  effectiveState,
  formatDay,
  promoAmountLine,
  promoStateChip,
} from "@/app/staff/promo-codes/messages"

// The Promo codes page's words. What a code may be, and whether it is free,
// is the database's; these only word it.

describe("the Promo codes page's words", () => {

  it("names each state, and reads an Active code past its last day as Expired", () => {
    expect(promoStateChip("active")).toEqual({ label: "Active", tone: "good" })
    expect(promoStateChip("paused")).toEqual({ label: "Paused", tone: "warn" })
    expect(promoStateChip("expired")).toEqual({ label: "Expired", tone: "warn" })
    expect(promoStateChip("ended")).toEqual({ label: "Ended", tone: "bad" })
    expect(effectiveState("active", "2026-11-08", "2026-11-09")).toBe("expired")
    // The last day still gives the discount.
    expect(effectiveState("active", "2026-11-09", "2026-11-09")).toBe("active")
    expect(effectiveState("active", null, "2026-11-09")).toBe("active")
    expect(effectiveState("paused", "2026-01-01", "2026-11-09")).toBe("paused")
    expect(effectiveState("ended", null, "2026-11-09")).toBe("ended")
  })

  it("writes the amount with the fee it leaves, and a day as a date", () => {
    expect(promoAmountLine(25000)).toEqual({ off: "TZS 25,000", fee: "· fee TZS 25,000" })
    expect(promoAmountLine(40000).fee).toBe("· fee TZS 10,000")
    expect(formatDay("2026-12-31")).toBe("31 Dec 2026")
  })
})
