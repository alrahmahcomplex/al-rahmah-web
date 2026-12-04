import { describe, expect, it } from "vitest"

import { listedValues, parsePick, pickedValues, pickFrom, pickPasses, pickWords, writePick } from "@/lib/list-board"

// A column's tick-box value list on the standard list page (#666 decisions 12
// and 24): what it keeps, what it lists, what the "Filtered by" line says,
// and how the address carries it.

const LISTED = ["AMINA", "BAKARI", "HALIMA", "ZAWADI"]

describe("a column's value pick", () => {
  it("keeps the values ticked, or every value but the unticked", () => {
    expect(pickPasses(null, "AMINA")).toBe(true)
    expect(pickPasses({ keep: true, values: ["AMINA"] }, "AMINA")).toBe(true)
    expect(pickPasses({ keep: true, values: ["AMINA"] }, "BAKARI")).toBe(false)
    expect(pickPasses({ keep: false, values: ["AMINA"] }, "AMINA")).toBe(false)
    expect(pickPasses({ keep: false, values: ["AMINA"] }, "BAKARI")).toBe(true)
  })

  it("lists the values on show and every value the pick names", () => {
    expect(listedValues(["BAKARI", "AMINA", "BAKARI"], { keep: true, values: ["ZAWADI"] })).toEqual(["BAKARI", "AMINA", "ZAWADI"])
    expect(listedValues(["AMINA"], null)).toEqual(["AMINA"])
  })

  it("ticks what the pick keeps, or what it doesn't leave out", () => {
    expect(pickedValues(null, LISTED)).toBeNull()
    expect(pickedValues({ keep: true, values: ["HALIMA"] }, LISTED)).toEqual(["HALIMA"])
    expect(pickedValues({ keep: false, values: ["HALIMA"] }, LISTED)).toEqual(["AMINA", "BAKARI", "ZAWADI"])
  })

  it("writes the shorter list, and no pick once every value is ticked", () => {
    expect(pickFrom(null, LISTED)).toBeNull()
    expect(pickFrom(LISTED, LISTED)).toBeNull()
    expect(pickFrom(["AMINA"], LISTED)).toEqual({ keep: true, values: ["AMINA"] })
    expect(pickFrom(["AMINA", "BAKARI"], LISTED)).toEqual({ keep: true, values: ["AMINA", "BAKARI"] })
    expect(pickFrom(["AMINA", "BAKARI", "HALIMA"], LISTED)).toEqual({ keep: false, values: ["ZAWADI"] })
    expect(pickFrom([], LISTED)).toEqual({ keep: true, values: [] })
  })

  it("chooses the shorter list over the whole year, so clearing another filter keeps the same rows", () => {
    // Another filter leaves A to D of a year that also holds E to H.
    const whole = [...LISTED, "ELIA", "FATUMA", "GRACE", "HAMISI"]
    const one = pickFrom(["BAKARI", "HALIMA", "ZAWADI"], LISTED, whole)
    const two = pickFrom(["HALIMA", "ZAWADI"], LISTED, whole)
    // Unticking one or two of the four shown both leave the year's other values in.
    for (const pick of [one, two]) for (const other of ["ELIA", "FATUMA", "GRACE", "HAMISI"]) expect(pickPasses(pick, other)).toBe(true)
    expect(one).toEqual({ keep: false, values: ["AMINA"] })
    expect(two).toEqual({ keep: false, values: ["AMINA", "BAKARI"] })
    // A value the list didn't offer keeps what the pick before said of it.
    const narrow = pickFrom(["ELIA"], ["ELIA", "FATUMA"], whole, { keep: true, values: ["AMINA", "ELIA", "FATUMA"] })
    expect(narrow).toEqual({ keep: true, values: ["AMINA", "ELIA"] })
  })

  it("says the one value, how many, all but some, or none", () => {
    expect(pickWords({ keep: true, values: ["AMINA"] }, LISTED, "students")).toBe("AMINA")
    expect(pickWords({ keep: true, values: ["AMINA", "BAKARI"] }, LISTED, "students")).toBe("2 students")
    expect(pickWords({ keep: false, values: ["AMINA"] }, LISTED, "students")).toBe("all but AMINA")
    expect(pickWords({ keep: false, values: ["AMINA", "BAKARI"] }, LISTED, "students")).toBe("all but 2")
    expect(pickWords({ keep: false, values: LISTED }, LISTED, "students")).toBe("none")
    expect(pickWords({ keep: true, values: [""] }, ["", "SKO-041"], "codes", (v) => v || "None")).toBe("None")
  })

  it("travels in the address as the name repeated, or name-not, and reads back", () => {
    const params = new URLSearchParams()
    writePick(params, "referral", { keep: true, values: ["SKO-041", ""] })
    writePick(params, "student", { keep: false, values: ["ZAWADI", "AMINA"] })
    writePick(params, "next", null)
    expect(params.toString()).toBe("referral=&referral=SKO-041&student-not=AMINA&student-not=ZAWADI")
    expect(parsePick(params, "referral")).toEqual({ keep: true, values: ["", "SKO-041"] })
    expect(parsePick(params, "student")).toEqual({ keep: false, values: ["AMINA", "ZAWADI"] })
    expect(parsePick(params, "next")).toBeNull()
    // Nothing ticked is one short mark, not every value left out.
    const none = new URLSearchParams()
    writePick(none, "student", { keep: true, values: [] })
    expect(none.toString()).toBe("student-none=1")
    expect(parsePick(none, "student")).toEqual({ keep: true, values: [] })
  })
})
