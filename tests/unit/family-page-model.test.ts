import { describe, expect, it } from "vitest"

import { custodianMembers, familyTitle, feesTitle, nameParts, studentNameOf, withOwnName } from "@/app/staff/family/model"

// The Family page's address and words (#512).

const A = "6eabee23-760d-44cd-9554-cf4700406625"
const B = "2d7b992c-0f62-4af2-ad8e-5faeaf0aa411"
const C = "7485f0aa-25d9-4051-8cba-69da479b2e5a"

describe("the Family page from a record (#514)", () => {

  it("shows the custodian's children oldest first, then those in the other school, never an unconfirmed match", () => {
    const hidden = [
      { leadId: C, unconfirmed: false },
      { leadId: "c0000000-0000-4000-8000-000000000001", unconfirmed: true },
    ]
    expect(custodianMembers(B, [{ id: A }, { id: B }], hidden)).toEqual({ ids: [A, B], others: [{ leadId: C, unconfirmed: false }] })
  })
})

describe("feesTitle", () => {

  it("names the year from a record, so an older year's fees never read as this year's", () => {
    expect(feesTitle([2026, 2026], true)).toBe("School fees for 2026")
  })
})

describe("familyTitle", () => {
  it("names the family by the fathers' last name when every father has the same one", () => {
    expect(
      familyTitle([
        { studentName: "NEEMA JUMA MRISHO", fatherFullName: "JUMA SALIM MRISHO" },
        { studentName: "HAMISI ALLY MRISHO", fatherFullName: "ALLY OMARI MRISHO" },
      ]),
    ).toBe("The Mrisho family")
    expect(
      familyTitle([
        { studentName: "NEEMA JUMA DE SOUZA", fatherFullName: "JUMA SALIM DE SOUZA" },
        { studentName: "HAMISI JUMA DE SOUZA", fatherFullName: "JUMA SALIM DE SOUZA" },
      ]),
    ).toBe("The De Souza family")
    expect(
      familyTitle([
        { studentName: "NEEMA JUMA SALIM", fatherFullName: "JUMA SALIM DE SOUZA", lastNameFrom: "father_middle" },
        { studentName: "HAMISI JUMA SALIM", fatherFullName: "JUMA SALIM DE SOUZA", lastNameFrom: "father_middle" },
      ]),
    ).toBe("The De Souza family")
  })

  it("lists the students' first names when the last names differ or one is missing", () => {
    expect(
      familyTitle([
        { studentName: "NEEMA JUMA MRISHO", fatherFullName: "JUMA SALIM MRISHO" },
        { studentName: "HAMISI JUMA MRISHO", fatherFullName: "JUMA SALIM MRISHO" },
        { studentName: "ZAWADI RASHIDI SAID", fatherFullName: "RASHIDI KOMBO SAID" },
      ]),
    ).toBe("The family of Neema, Hamisi and Zawadi")
    expect(
      familyTitle([
        { studentName: "NEEMA JUMA MRISHO", fatherFullName: null },
        { studentName: "HAMISI JUMA MRISHO", fatherFullName: null },
      ]),
    ).toBe("The family of Neema and Hamisi")
  })
})

describe("the student's name", () => {

  it("changes only the student's own name, keeping the rest of the stored name word for word", () => {
    expect(withOwnName("NEEMA JUMA DE SOUZA", "NEEMA", "amina")).toBe("AMINA JUMA DE SOUZA")
    expect(withOwnName("MARY ANNE JUMA MRISHO", "MARY ANNE", "MARIA")).toBe("MARIA JUMA MRISHO")
    // Nothing after the own name, an own name the stored name does not start with, or nothing typed: built from the boxes instead.
    expect(withOwnName("AMINA", "AMINA", "ZAINA")).toBeNull()
    expect(withOwnName("NEEMA JUMA MRISHO", "AMINA", "ZAINA")).toBeNull()
    expect(withOwnName("NEEMA JUMA MRISHO", "NEEMA", " ")).toBeNull()
  })

  it("keeps a last name of two words whole, so a change to the student's own name keeps it", () => {
    const parts = nameParts("NEEMA JUMA DE SOUZA", "JUMA SALIM DE SOUZA")
    expect(parts).toEqual({ firstName: "NEEMA", fatherFirst: "JUMA", fatherMiddle: "SALIM", fatherLast: "DE SOUZA" })
    expect(studentNameOf("AMINA", parts.fatherFirst, parts.fatherLast)).toBe("AMINA JUMA DE SOUZA")
    // Built with only the last word: the stored student name says so.
    expect(nameParts("NEEMA JUMA SOUZA", "JUMA SALIM DE SOUZA")).toMatchObject({ fatherMiddle: "SALIM DE", fatherLast: "SOUZA" })
  })

  it("splits names built from the father's middle name, keeping multi-word own, middle and last names whole", () => {
    expect(nameParts("NEEMA JUMA SALIM", "JUMA SALIM MRISHO", "father_middle")).toEqual({
      firstName: "NEEMA",
      fatherFirst: "JUMA",
      fatherMiddle: "SALIM",
      fatherLast: "MRISHO",
    })
    expect(nameParts("MARY ANNE JUMA SALIM", "JUMA SALIM DE SOUZA", "father_middle")).toEqual({
      firstName: "MARY ANNE",
      fatherFirst: "JUMA",
      fatherMiddle: "SALIM",
      fatherLast: "DE SOUZA",
    })
    expect(nameParts("NEEMA JUMA ABU BAKAR", "JUMA ABU BAKAR MRISHO", "father_middle")).toEqual({
      firstName: "NEEMA",
      fatherFirst: "JUMA",
      fatherMiddle: "ABU BAKAR",
      fatherLast: "MRISHO",
    })
  })

  it("falls back to first words for a name not built from the father's", () => {
    expect(nameParts("AMINA HASSANI", null)).toEqual({ firstName: "AMINA", fatherFirst: "", fatherMiddle: "", fatherLast: "" })
    expect(nameParts("AMINA HASSANI ALI", "JUMA SALIM MRISHO")).toEqual({ firstName: "AMINA", fatherFirst: "JUMA", fatherMiddle: "SALIM", fatherLast: "MRISHO" })
    expect(nameParts("AMINA JUMA MRISHO", "JUMA MRISHO")).toEqual({ firstName: "AMINA", fatherFirst: "JUMA", fatherMiddle: "", fatherLast: "MRISHO" })
  })
})
