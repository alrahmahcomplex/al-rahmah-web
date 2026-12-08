import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { searchAreasFor } from "@/app/staff/_new-shell/search-areas"
import { studentFilters } from "@/lib/services/staff-search"

describe("which areas a person's search reads", () => {

  it("leaves the Fee schedule's amounts to staff who can view payments, though managing academic years opens the page", () => {
    expect(searchAreasFor(["academic_years.manage"], false)).toEqual([])
    expect(searchAreasFor(["payments.view", "school.secondary"], false)).toEqual(["fees", "seats"])
    // Seats lists students: no Seats without a school (#614).
    expect(searchAreasFor(["payments.view"], false)).toEqual(["fees"])
  })
})

describe("the student filters", () => {

  it("keeps out every character that could act inside PostgREST's or=()", () => {
    // The comma parts words, as everywhere in the search; what is left of each is letters and dots.
    expect(studentFilters('a"),id.eq.(x')).toEqual(['student_name_key.imatch."(^| )a"', 'student_name_key.imatch."(^| )id[.]eq[.]x"'])
    expect(studentFilters("*(),")).toBeNull()
    expect(studentFilters("   ")).toBeNull()
  })
})
