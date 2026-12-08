import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { studentFilters } from "@/lib/services/staff-search"

describe("the student filters", () => {
  it("keeps out every character that could act inside PostgREST's or=()", () => {
    // The comma parts words, as everywhere in the search; what is left of each is letters and dots.
    expect(studentFilters('a"),id.eq.(x')).toEqual(['student_name_key.imatch."(^| )a"', 'student_name_key.imatch."(^| )id[.]eq[.]x"'])
    expect(studentFilters("*(),")).toBeNull()
    expect(studentFilters("   ")).toBeNull()
  })
})
