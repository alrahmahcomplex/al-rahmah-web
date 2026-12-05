import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { batchToast, budgetLeftLine, budgetLine } from "@/app/staff/agents/invite-batch-outcome"
import { dailyBudgetLeft, readInviteBudgetConfig } from "@/lib/services/agent-invite-batches"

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

describe("the daily budget", () => {
  it("is the daily cap less the staff reserve less what went today", () => {
    expect(dailyBudgetLeft({ dailyCap: 100, staffReserve: 20 }, 0)).toBe(80)
    expect(dailyBudgetLeft({ dailyCap: 100, staffReserve: 20 }, 75)).toBe(5)
  })

  it("never goes below zero", () => {
    expect(dailyBudgetLeft({ dailyCap: 100, staffReserve: 20 }, 90)).toBe(0)
    expect(dailyBudgetLeft({ dailyCap: 10, staffReserve: 20 }, 0)).toBe(0)
  })
})

describe("the budget line", () => {
  it("shows what's used and left today", () => {
    expect(budgetLine({ dailyCap: 100, staffReserve: 20 }, 12)).toBe(
      "Today's budget for agent invites: 12 of 80 used, 68 left. That's 80 a day (the email service's 100, less 20 kept for staff invites); it resets at 03:00 East Africa Time.",
    )
  })

  it("says when the budget isn't configured", () => {
    expect(budgetLine(null, null)).toMatch(/isn't configured \(EMAIL_DAILY_CAP and STAFF_INVITE_RESERVE\)/)
  })
})

describe("Send invites' toast and budget line (#669)", () => {
  it("counts what was sent and what failed", () => {
    expect(batchToast({ sent: 8, failed: 1 })).toBe("Invites: 8 sent, 1 failed.")
    expect(batchToast({ sent: 3, failed: 0 })).toBe("Invites: 3 sent.")
    expect(batchToast(null)).toMatch(/^Invites sent\. Reload/)
  })

  it("says how many of today's emails are left, or nothing when unread", () => {
    expect(budgetLeftLine({ dailyCap: 100, staffReserve: 20 }, 39)).toBe("Today: 41 of 80 emails left.")
    expect(budgetLeftLine({ dailyCap: 100, staffReserve: 20 }, 95)).toBe("Today: 0 of 80 emails left.")
    expect(budgetLeftLine({ dailyCap: 100, staffReserve: 20 }, null)).toBeNull()
  })
})
