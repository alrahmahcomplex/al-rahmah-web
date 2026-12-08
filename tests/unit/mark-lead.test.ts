import { describe, expect, it } from "vitest"
import { marksAllowed } from "@/lib/services/lead-closure"

describe("marksAllowed", () => {
  it("offers both marks on an unmarked lead, Archive alone on an Inactive one, and none on an Archived one", () => {
    expect(marksAllowed(null)).toEqual(["inactive", "archived"])
    expect(marksAllowed("Inactive")).toEqual(["archived"])
    expect(marksAllowed("Archived")).toEqual([])
  })
})
