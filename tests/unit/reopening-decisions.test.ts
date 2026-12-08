import { describe, expect, it } from "vitest"
import { needsRetakeChoice } from "@/lib/services/reopening-requests"

describe("the retake choice", () => {
  it("applies to a lead declined from Interviewed or Enrolled only", () => {
    expect(needsRetakeChoice("Interviewed")).toBe(true)
    expect(needsRetakeChoice("Enrolled")).toBe(true)
    expect(needsRetakeChoice("Visited")).toBe(false)
    expect(needsRetakeChoice("Applied")).toBe(false)
    expect(needsRetakeChoice(null)).toBe(false)
    // A current student had no interview and always comes back without one (#581).
    expect(needsRetakeChoice("Interviewed", true)).toBe(false)
    expect(needsRetakeChoice("Enrolled", true)).toBe(false)
  })
})
