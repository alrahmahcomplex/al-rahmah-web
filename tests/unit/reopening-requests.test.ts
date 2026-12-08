import { describe, expect, it } from "vitest"
import {
  alreadyRequested,
  reopeningSourceOf,
} from "@/app/staff/applicants/[id]/reopening-outcome"

describe("the reopen page's source", () => {
  it("keeps lead and re_application, and reads anything else as the duplicate hand-off", () => {
    expect(reopeningSourceOf("lead")).toBe("lead")
    expect(reopeningSourceOf("re_application")).toBe("re_application")
    expect(reopeningSourceOf("duplicate_match")).toBe("duplicate_match")
    // A visit without a recognised source counts as the lead screen, never as
    // a front-desk duplicate.
    expect(reopeningSourceOf(undefined)).toBe("lead")
    expect(reopeningSourceOf("something-else")).toBe("lead")
    expect(reopeningSourceOf(["duplicate_match", "lead"])).toBe("lead")
  })
})

describe("already requested", () => {
  it("names who asked and the day, in Tanzania time", () => {
    expect(alreadyRequested("Test Admissions", "2026-09-27T22:30:00Z")).toBe(
      "Reopening already requested by Test Admissions on 28 Sept 2026.",
    )
  })
})
