import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
import { readInviteBudgetConfig } from "@/lib/services/agent-invite-batches"

// Invite batches' configuration, budget arithmetic and report wording (#192).

describe("the budget's configuration", () => {
  it("reads the daily cap and the staff reserve as whole numbers", () => {
    expect(readInviteBudgetConfig({ EMAIL_DAILY_CAP: "100", STAFF_INVITE_RESERVE: "20" })).toEqual({
      dailyCap: 100,
      staffReserve: 20,
    })
  })

  it("is missing when either value is absent or isn't a whole number", () => {
    expect(readInviteBudgetConfig({ EMAIL_DAILY_CAP: "100" })).toBeNull()
    expect(readInviteBudgetConfig({ STAFF_INVITE_RESERVE: "20" })).toBeNull()
    expect(readInviteBudgetConfig({ EMAIL_DAILY_CAP: "100.5", STAFF_INVITE_RESERVE: "20" })).toBeNull()
    expect(readInviteBudgetConfig({ EMAIL_DAILY_CAP: "-1", STAFF_INVITE_RESERVE: "20" })).toBeNull()
    expect(readInviteBudgetConfig({ EMAIL_DAILY_CAP: "", STAFF_INVITE_RESERVE: "20" })).toBeNull()
  })
})
