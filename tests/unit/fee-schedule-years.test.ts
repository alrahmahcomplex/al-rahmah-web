import { describe, expect, it } from "vitest"

import { canEditAcademicYear, canEditFeeAmounts, canReadFeeSchedule, canSeeFeeAmounts } from "@/app/staff/fees/years"

describe("canReadFeeSchedule", () => {
  it("opens to staff who may view payments or manage academic years, and no one else", () => {
    expect(canReadFeeSchedule(["payments.view"])).toBe(true)
    expect(canReadFeeSchedule(["academic_years.manage"])).toBe(true)
    expect(canReadFeeSchedule(["leads.view", "payments.record"])).toBe(false)
  })
})

describe("canSeeFeeAmounts", () => {
  it("needs payments.view, which the database requires to read amounts", () => {
    expect(canSeeFeeAmounts(["payments.view"])).toBe(true)
    expect(canSeeFeeAmounts(["academic_years.manage"])).toBe(false)
  })
})

describe("canEditFeeAmounts", () => {
  it("needs payments.record and payments.view, so nobody saves over a year they can't read", () => {
    expect(canEditFeeAmounts(["payments.view", "payments.record"])).toBe(true)
    expect(canEditFeeAmounts(["payments.record", "academic_years.manage"])).toBe(false)
    expect(canEditFeeAmounts(["payments.view"])).toBe(false)
  })
})

describe("canEditAcademicYear", () => {
  it("needs academic_years.manage and payments.view, so nobody changes a start or seats they can't read", () => {
    expect(canEditAcademicYear(["payments.view", "academic_years.manage"])).toBe(true)
    expect(canEditAcademicYear(["academic_years.manage"])).toBe(false)
    expect(canEditAcademicYear(["payments.view", "payments.record"])).toBe(false)
  })
})
