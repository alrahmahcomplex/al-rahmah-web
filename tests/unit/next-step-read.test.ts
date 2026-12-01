import { beforeEach, describe, expect, it, vi } from "vitest"

import { nextStep } from "@/lib/lead-next-step"
import { tanzaniaToday } from "@/lib/school-calendar"
import type { NextStepFacts } from "@/lib/services/lead-next-steps"

const reads = vi.hoisted(() => ({ readNextStepFacts: vi.fn() }))
vi.mock("@/app/staff/applicants/[id]/lead-reads", () => ({ readNextStepFacts: reads.readNextStepFacts }))

import { readNextStep } from "@/app/staff/applicants/[id]/next-step-read"

// The record's Next step and the Applicants side sheet read the lead's next
// step from the Applicants list's one call (lead_next_step_inputs), and decide
// it with the same rule, today in Tanzania.

const LEAD = "1ead0000-0000-4000-8000-000000000001"

const FACTS: NextStepFacts = {
  status: "Interviewed",
  closure: null,
  interview: { feeStatus: "Paid", amount: 50_000, result: "Passed", agreementSigned: false },
  registration: null,
  enrolWithoutRetake: false,
  release: { blocked: null, sent: true, changedSinceSent: false },
  fee: { priority: null },
  followUps: { dueOn: null, needsDate: false },
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe("the lead's next step", () => {
  it("is decided from the one call's facts, today", async () => {
    reads.readNextStepFacts.mockResolvedValue({ ok: true, data: new Map([[LEAD, FACTS]]) })
    expect(await readNextStep({ id: LEAD })).toEqual(nextStep({ ...FACTS, today: tanzaniaToday() }))
    expect(reads.readNextStepFacts).toHaveBeenCalledWith(LEAD)
  })

  it("can't be worked out when the facts can't be read", async () => {
    reads.readNextStepFacts.mockResolvedValue({ ok: false, error: "unavailable" })
    expect(await readNextStep({ id: LEAD })).toBeNull()
  })

  it("can't be worked out for a lead the call did not find", async () => {
    reads.readNextStepFacts.mockResolvedValue({ ok: true, data: new Map() })
    expect(await readNextStep({ id: LEAD })).toBeNull()
  })
})
