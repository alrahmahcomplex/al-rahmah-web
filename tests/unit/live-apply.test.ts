import { describe, expect, it } from "vitest"

import { MIN_SHOWN_APPLICATIONS, shownApplicationCount } from "@/lib/live-apply"

describe("the application count the form states", () => {
  it("is left out when unknown or below 100", () => {
    expect(MIN_SHOWN_APPLICATIONS).toBe(100)
    for (const count of [null, 0, 99]) expect(shownApplicationCount(count)).toBeNull()
  })
})
