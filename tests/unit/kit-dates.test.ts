import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { addDays, daysBetween, isoOf, localOf, mondayOf, parseDayFirst, showDayFirst } from "@/components/kit/dates"

// The kit's day-first dates and 24-hour times (#358). A date is submitted as
// "YYYY-MM-DD" and a date with a time as the datetime-local format, so no
// server action changes.

describe("parseDayFirst", () => {
  it("refuses impossible dates", () => {
    expect(parseDayFirst("31/02/2026")).toBeNull()
    expect(parseDayFirst("29/02/2026")).toBeNull()
    expect(parseDayFirst("31/04/2026")).toBeNull()
    expect(parseDayFirst("00/01/2026")).toBeNull()
    expect(parseDayFirst("12/13/2026")).toBeNull()
  })
})

// Tanzania is UTC+3: the usual slip there (toISOString on local midnight) moves a date back a day.
describe("in a time zone ahead of UTC (Dar es Salaam)", () => {
  const zone = process.env.TZ
  beforeAll(() => {
    process.env.TZ = "Africa/Dar_es_Salaam"
  })
  afterAll(() => {
    process.env.TZ = zone
  })

  it("turns a calendar day into YYYY-MM-DD and back without a shift, across month and year ends", () => {
    for (const day of ["2026-01-01", "2026-02-28", "2026-03-01", "2026-10-31", "2026-11-01", "2026-12-31", "2028-02-29"]) {
      expect(isoOf(localOf(day))).toBe(day)
      expect(parseDayFirst(showDayFirst(day))).toBe(day)
    }
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01")
    expect(mondayOf("2026-11-01")).toBe("2026-10-26")
  })
})

describe("daysBetween", () => {
  it("counts whole days either way, across months and a leap day", () => {
    expect(daysBetween("2026-12-10", "2026-12-10")).toBe(0)
    expect(daysBetween("2026-12-10", "2026-12-11")).toBe(1)
    expect(daysBetween("2026-12-11", "2026-12-10")).toBe(-1)
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2)
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1)
  })
})
