import { describe, expect, it } from "vitest"

import { exactly } from "@/components/guided-form/type-ahead"
import { COUNTRY_NAMES, onList, OUTSIDE_TANZANIA, regionsOutsideFirst } from "@/lib/places"

// The type-ahead rules (#511, prototype v53) and the lists they read.

const REGIONS = ["Dar es Salaam", "Pwani", "Outside Tanzania", "Dodoma", "Kagera", "Katavi", "Kaskazini Unguja", "Arusha"]
const options = regionsOutsideFirst(REGIONS).map((r) => ({ value: r, label: r === OUTSIDE_TANZANIA ? "Outside Tanzania (Other Country)" : r }))

describe("a whole option typed", () => {
  it("is found in any capitals and with spaces at either end", () => {
    expect(exactly(options, " dodoma ")?.value).toBe("Dodoma")
    expect(exactly(options, "outside tanzania (other country)")?.value).toBe("Outside Tanzania")
    expect(exactly(options, "dodo")).toBeNull()
    expect(exactly(options, "")).toBeNull()
  })
})

describe("the country list", () => {

  it("finds a name in the list's spelling", () => {
    expect(onList(COUNTRY_NAMES, "  south   africa ")).toBe("South Africa")
    expect(onList(COUNTRY_NAMES, "Narnia")).toBeNull()
  })
})
