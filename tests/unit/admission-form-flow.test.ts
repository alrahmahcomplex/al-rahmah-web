import { describe, expect, it } from "vitest"

import { EMPTY_PARENT, type ChildDraft } from "@/app/apply/draft"
import {
  defaultYear,
  studentName,
  wireChild,
  wireParent,
} from "@/app/apply/flow"
const father = { fatherFirst: "SALIM", fatherMiddle: "OMARI", fatherLast: "MFANO" }
const neema: ChildDraft = { card: 3, firstName: "NEEMA", ...father, lastNameFrom: "father_last", gender: "Girl", className: "FORM 1", enrollmentYear: 2027, dayOrBoarding: "Day" }
const parent = { ...EMPTY_PARENT, custodian: "other" as const, firstName: "ASHA", middleName: "ALI", lastName: "MFANO", relationship: "Mother", phone: "0712 345 678" }

describe("the names the page sends (the names contract, #400)", () => {

  it("sends the last-name choice, and the name it builds ends with the father's middle name when picked (#513)", () => {
    const middle = { ...neema, lastNameFrom: "father_middle" as const }
    expect(wireChild(middle)).toMatchObject({ fatherMiddle: "OMARI", fatherLast: "MFANO", lastNameFrom: "father_middle" })
    expect(studentName(middle)).toBe("NEEMA SALIM OMARI")
    expect(studentName(neema)).toBe("NEEMA SALIM MFANO")
  })

  it("with The father picked, sends the first student's father as the custodian, relationship Father", () => {
    const switched = { ...parent, custodian: "father" as const, relationship: "Mother" }
    const second = { ...neema, card: 9, fatherFirst: "HAMISI", fatherMiddle: "BAKARI", fatherLast: "JUMA" }
    expect(wireParent(switched, [neema, second])).toMatchObject({ firstName: "SALIM", middleName: "OMARI", lastName: "MFANO", relationship: "Father" })
  })
})

describe("a student's year", () => {
  it("is the current admission year: this year before 1 June, next year from 1 June", () => {
    expect(defaultYear([2026, 2027], "2026-04-01")).toBe(2026)
    expect(defaultYear([2026, 2027], "2026-05-31")).toBe(2026)
    expect(defaultYear([2026, 2027], "2026-06-01")).toBe(2027)
    expect(defaultYear([2026, 2027], "2026-12-31")).toBe(2027)
    expect(defaultYear([2027, 2028], "2027-01-01")).toBe(2027)
  })
})
