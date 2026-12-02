import { describe, expect, test } from "vitest"

import { stayingText } from "@/app/staff/seats/stream-sheets"

// The Seats Change sheet's floor for the seats (#590, C2a): the database
// takes least(children staying, seats), so a stream over its seats keeps
// them and can still be renamed or changed.
describe("the seats can't go below", () => {
  test("the children staying, in a stream within its seats", () => {
    expect(stayingText("FORM 1", null, 3, 40)).toBe("3 children stay in it, so the seats can’t go below 3.")
    expect(stayingText("FORM 1", "C", 1, 40)).toBe("1 child stays in FORM 1 C, so the seats can’t go below 1.")
  })

  test("its seats, in a stream over them", () => {
    expect(stayingText("FORM 1", null, 43, 40)).toBe("43 children stay in it, over its 40 seats, so the seats can’t go below 40.")
  })
})
