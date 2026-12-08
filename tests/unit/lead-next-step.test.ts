import { describe, expect, it } from "vitest"

import { enrolsWithoutRetake, nextStep, type NextStepInput } from "@/lib/lead-next-step"

const TODAY = "2026-11-07"

// A Visited lead with nothing else on it.
function lead(overrides: Partial<NextStepInput> = {}): NextStepInput {
  return {
    status: "Visited",
    closure: null,
    interview: null,
    registration: null,
    enrolWithoutRetake: false,
    release: null,
    fee: { priority: null },
    followUps: { dueOn: null, needsDate: false },
    today: TODAY,
    ...overrides,
  }
}

const UNPAID = { feeStatus: "Not Paid", amount: 50000, result: null, agreementSigned: false } as const
const PASSED = { feeStatus: "Paid", amount: 50000, result: "Passed", agreementSigned: false } as const
const CONDITIONAL = { feeStatus: "Paid", amount: 50000, result: "Conditional", agreementSigned: false } as const
const SIGNED = { ...CONDITIONAL, agreementSigned: true } as const
const FAILED = { feeStatus: "Paid", amount: 50000, result: "Failed", agreementSigned: false } as const
const SENT = { blocked: null, sent: true, changedSinceSent: false } as const

describe("the next step on a lead", () => {
  it("is the closed banner for a Declined lead or one with a closure mark", () => {
    expect(nextStep(lead({ status: "Declined" }))).toEqual({ kind: "closed" })
    expect(nextStep(lead({ closure: "Inactive" }))).toEqual({ kind: "closed" })
    expect(nextStep(lead({ status: "Enrolled", closure: "Archived" }))).toEqual({ kind: "closed" })
  })

  it("is nothing for an Enrolled lead, even with a follow-up due", () => {
    expect(nextStep(lead({ status: "Enrolled", followUps: { dueOn: "2026-11-01", needsDate: false } }))).toEqual({
      kind: "enrolled",
    })
  })

  it("registers the retaken interview after a reopening for a retake, whatever the old interview says", () => {
    const reopened = lead({
      status: "Interviewed",
      interview: FAILED,
      registration: "retake",
      release: SENT,
      followUps: { dueOn: "2026-11-20", needsDate: false },
    })
    expect(nextStep(reopened)).toEqual({ kind: "register-interview", retake: true })
  })

  it("goes straight to the School fee once enrolling without a retaken interview is approved", () => {
    const approved = { status: "Interviewed", interview: FAILED, release: SENT, enrolWithoutRetake: true } as const
    const planned = { dueOn: "2026-11-20", needsDate: false }
    expect(nextStep(lead({ ...approved, followUps: planned }))).toEqual({ kind: "record-deposit" })
    expect(nextStep(lead({ ...approved, fee: { priority: "Deposit" } }))).toEqual({
      kind: "collect-school-fee",
      priority: "Deposit",
    })
  })

  it("collects the interview fee before anything else on the interview, with the amount", () => {
    expect(nextStep(lead({ status: "Interviewed", interview: { ...UNPAID, result: "Passed" } }))).toEqual({
      kind: "collect-interview-fee",
      amount: 50000,
    })
  })

  it("plans a follow-up after a Failed result went out, or waits for the one planned", () => {
    expect(nextStep(lead({ status: "Interviewed", interview: FAILED, release: SENT }))).toEqual({
      kind: "schedule-follow-up",
      reason: "failed",
    })
    const planned = { dueOn: "2026-11-20", needsDate: false }
    expect(nextStep(lead({ status: "Interviewed", interview: FAILED, release: SENT, followUps: planned }))).toEqual({
      kind: "wait-for-follow-up",
      dueOn: "2026-11-20",
    })
  })

  it("waits for the agreement of a Conditional result once it went out, then collects the School fee", () => {
    expect(nextStep(lead({ status: "Interviewed", interview: CONDITIONAL, release: SENT }))).toEqual({ kind: "sign-agreement" })
    expect(nextStep(lead({ status: "Interviewed", interview: SIGNED, release: SENT }))).toEqual({ kind: "record-deposit" })
    expect(nextStep(lead({ status: "Interviewed", interview: SIGNED, release: SENT, fee: { priority: "Deposit" } }))).toEqual({
      kind: "collect-school-fee",
      priority: "Deposit",
    })
  })

  it("can't say how much is paid when the School fee can't be read", () => {
    expect(nextStep(lead({ status: "Interviewed", interview: PASSED, release: SENT, fee: null }))).toEqual({
      kind: "school-fee-unknown",
    })
  })
})

describe("whether payments may go ahead despite a Failed result", () => {
  const approved = (decidedAt: string, enrolWithoutRetake: boolean | null) =>
    ({ state: "approved", decidedAt, enrolWithoutRetake }) as const

  it("follows the latest approved reopening, as reopened_to_enrol does", () => {
    expect(enrolsWithoutRetake([approved("2026-10-01T09:00:00Z", true)])).toBe(true)
    // A later approval without the choice takes it away, in any order given.
    expect(enrolsWithoutRetake([approved("2026-10-01T09:00:00Z", true), approved("2026-11-01T09:00:00Z", null)])).toBe(false)
    expect(enrolsWithoutRetake([approved("2026-11-01T09:00:00Z", false), approved("2026-10-01T09:00:00Z", true)])).toBe(false)
  })

  it("ignores requests that were rejected or withdrawn, and a lead never reopened", () => {
    expect(
      enrolsWithoutRetake([
        approved("2026-10-01T09:00:00Z", true),
        { state: "rejected", decidedAt: "2026-11-01T09:00:00Z", enrolWithoutRetake: null },
        { state: "withdrawn", decidedAt: "2026-11-02T09:00:00Z", enrolWithoutRetake: null },
      ]),
    ).toBe(true)
    expect(enrolsWithoutRetake([])).toBe(false)
  })
})
