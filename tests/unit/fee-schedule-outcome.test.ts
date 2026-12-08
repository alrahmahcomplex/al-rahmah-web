import { describe, expect, it } from "vitest"

import { academicYearOutcome } from "@/app/staff/fees/outcome"

describe("academicYearOutcome", () => {

  it("says when the year has no schedule, the role can't set it, or nothing could be saved", () => {
    expect(academicYearOutcome({ kind: "stale", field: "academic_year_start" }, 2027)).toEqual({
      status: "refused",
      field: "academic_year_start",
      stale: true,
      message:
        "Someone else changed the start while you were editing. Cancel to see their change, then make yours again.",
    })
    expect(academicYearOutcome({ kind: "no-schedule" }, 2027)).toMatchObject({
      message: "The 2027 Fee schedule hasn't been created yet. The Accountant creates it first.",
    })
    expect(academicYearOutcome({ kind: "forbidden" }, 2027)).toMatchObject({
      message: "Your role can't set the Academic-year start.",
    })
    expect(academicYearOutcome({ kind: "unavailable" }, 2027)).toMatchObject({
      message: "The start could not be saved. Try again in a moment.",
    })
  })
})
