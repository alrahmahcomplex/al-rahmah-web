import { afterEach, describe, expect, it, vi } from "vitest"

import { DRAFT_KEY, writeDraft, type Draft } from "@/app/apply/draft"

const DRAFT: Draft = {
  parent: {
    firstName: "AMINA",
    middleName: "HASSANI",
    lastName: "FIXTURE",
    custodian: "other",
    relationship: "Mother",
    relationshipDescription: "",
    phone: "0700 000 900",
    whatsapp: "",
  },
  children: [
    { card: 4, firstName: "ZAWADI", fatherFirst: "JUMA", fatherMiddle: "ALI", fatherLast: "FIXTURE", lastNameFrom: "father_middle", gender: "Girl", className: "STD 2", enrollmentYear: 2027, dayOrBoarding: "Day" },
    { card: 7, firstName: "JUMA", fatherFirst: "JUMA", fatherMiddle: "ALI", fatherLast: "FIXTURE", lastNameFrom: "father_last", gender: "Boy", className: "FORM 1", enrollmentYear: 2026, dayOrBoarding: "Boarding" },
  ],
  discountCode: "AMINA-1",
  linkCode: "BJN-402",
  done: ["name-1", "gender-1", "class-1", "board-1", "name-2", "pname"],
}

afterEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
  window.localStorage.clear()
})

describe("the Admission form's draft", () => {

  it("lives in sessionStorage only, and holds no submission key or security token", () => {
    writeDraft(DRAFT)
    expect(window.localStorage.length).toBe(0)
    expect(document.cookie).toBe("")
    const stored = JSON.parse(window.sessionStorage.getItem(DRAFT_KEY)!)
    expect(Object.keys(stored).sort()).toEqual(["children", "discountCode", "done", "linkCode", "parent", "version"])
    expect(JSON.stringify(stored)).not.toMatch(/submission|turnstile|token|card/i)
  })
})
