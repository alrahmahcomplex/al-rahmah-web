import { afterAll, beforeAll, describe, expect, it } from "vitest"

import {
  addDays,
  isoOf,
  localOf,
  mondayOf,
  parseDayFirst,
  showDayFirst,
} from "@/components/kit/dates"

// The kit's day-first dates and 24-hour times (#358). A date is submitted as
// "YYYY-MM-DD" and a date with a time as the datetime-local format, so no
// server action changes.

describe("parseDayFirst", () => {
  it("reads the day first and gives YYYY-MM-DD", () => {
    expect(parseDayFirst("25/09/2026")).toBe("2026-09-25")
    expect(parseDayFirst("03/04/2026")).toBe("2026-04-03")
  })

  it("refuses impossible dates", () => {
    expect(parseDayFirst("31/02/2026")).toBeNull()
    expect(parseDayFirst("29/02/2026")).toBeNull()
    expect(parseDayFirst("31/04/2026")).toBeNull()
    expect(parseDayFirst("00/01/2026")).toBeNull()
    expect(parseDayFirst("12/13/2026")).toBeNull()
  })

  it("accepts 29 February in a leap year only", () => {
    expect(parseDayFirst("29/02/2028")).toBe("2028-02-29")
    expect(parseDayFirst("29/02/2100")).toBeNull()
    expect(parseDayFirst("29/02/2000")).toBe("2000-02-29")
  })
})

// A device in a time zone behind UTC (Los Angeles) must not move any date by a day.
describe("in a time zone behind UTC", () => {
  const zone = process.env.TZ
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles"
  })
  afterAll(() => {
    process.env.TZ = zone
  })

  it("is really behind UTC", () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBeGreaterThan(0)
  })

  it("turns a calendar day into YYYY-MM-DD and back without a shift", () => {
    for (const day of ["2026-01-01", "2026-02-28", "2026-03-31", "2026-11-01", "2026-12-31", "2028-02-29"]) {
      expect(isoOf(localOf(day))).toBe(day)
      expect(parseDayFirst(showDayFirst(day))).toBe(day)
    }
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

  it("is really ahead of UTC", () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-180)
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
