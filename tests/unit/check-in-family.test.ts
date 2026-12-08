import { describe, expect, it } from "vitest"
import { familyRefusal } from "@/app/staff/check-in/outcome"

describe("a refused Family lookup", () => {

  it("lets staff go on without the check when the check itself failed", () => {
    expect(familyRefusal({ kind: "unavailable" })).toMatchObject({ status: "refused", field: null, canSkip: true })
  })
})
