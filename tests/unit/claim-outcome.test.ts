import { describe, expect, it } from "vitest"

import { claimRefusal, confirmedOutcome } from "@/app/staff/agents/claim-outcome"

// The queue's words (#193): a confirmed claim stands whatever the invite does.

describe("after Confirm", () => {
  const agent = { fullName: "Zawadi Juma" }

  it("keeps the email saved when the invite fails, and says why", () => {
    expect(confirmedOutcome(agent, "z@example.test", { ok: false, error: { kind: "rate-limited" } })).toEqual({
      status: "done",
      message: "Email confirmed for Zawadi Juma. Invite not sent: the hourly email limit is reached. Resend later.",
    })
  })
})

describe("a refused decision", () => {

  it("never offers to replace an email the record already has", () => {
    expect(claimRefusal({ kind: "has-email" })).toMatch(/a claim never replaces/)
  })
})
