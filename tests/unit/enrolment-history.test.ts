import { describe, expect, it } from "vitest"

import { enrolledBy } from "@/app/staff/applicants/[id]/enrolment-text"

describe("what enrolled a lead, on the School fee section", () => {
  it("names the payment with its amount, or the Academic-year start", () => {
    expect(enrolledBy({ on: "2026-10-04", by: { kind: "payment", type: "full_payment", amount: 2_000_000 } })).toBe(
      "By the Full payment of TZS 2,000,000",
    )
    expect(enrolledBy({ on: "2026-10-04", by: { kind: "payment", type: "fee_waived", amount: null } })).toBe("By Fee waived")
    expect(enrolledBy({ on: "2027-01-11", by: { kind: "academic-year-start" } })).toBe("By the Academic-year start")
  })
})
