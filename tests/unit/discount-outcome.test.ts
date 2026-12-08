import { describe, expect, it } from "vitest"

import {
  feeBecomes,
  parseAmount,
  standardHelp,
} from "@/app/staff/agents/discount-outcome"

// The discount sheets' words on Marketing Agents. The amounts and the
// families they move are the database's; these only word them.

describe("the discount sheets' words", () => {
  it("reads a typed amount as whole shillings from 0 to 50,000, or nothing", () => {
    expect(parseAmount("15000")).toBe(15000)
    expect(parseAmount(" 0 ")).toBe(0)
    expect(parseAmount("50000")).toBe(50000)
    expect(parseAmount("50001")).toBeNull()
    expect(parseAmount("-500")).toBeNull()
    expect(parseAmount("12.5")).toBeNull()
    expect(parseAmount("")).toBeNull()
    expect(parseAmount("1e4")).toBeNull()
  })

  it("says the fee an amount leaves, and who the standard covers", () => {
    expect(feeBecomes(15000)).toBe("Fee becomes TZS 35,000")
    expect(standardHelp(12000, 3)).toBe(
      "Fee becomes TZS 38,000 for 3 agents on the standard amount. The agent sign-up page quotes this figure.",
    )
    expect(standardHelp(10000, 1)).toContain("for 1 agent on")
  })
})
