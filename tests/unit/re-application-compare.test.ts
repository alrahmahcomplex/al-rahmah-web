import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { compareFields } from "@/app/staff/re-applications/[id]/compare"
import type { Lead } from "@/lib/services/leads"
import { submittedChange } from "@/lib/services/re-application-apply"
import type { SubmittedDetails } from "@/lib/services/re-applications"

// Comparing a Re-application with its lead (#78): the rows side by side, which
// are highlighted, and what Apply would write.

const lead: Lead = {
  id: "1ead0000-0000-4000-8000-000000000301",
  admissionNumber: "ADMSN-90301",
  studentName: "Zuberi Marudio",
  className: "STD 3",
  enrollmentYear: 2027,
  dayOrBoarding: "Day",
  gender: null,
  status: "Applied",
  closure: null,
  visitDate: null,
  returningFamily: true,
  initiallyDeclined: false,
  currentStudent: false,
  contact: {
    id: "c0c0c0c0-0000-4000-8000-000000000301",
    fullName: "Saida Marudio",
    relationship: "Mother",
    relationshipDescription: null,
    phone: "+255700000301",
    whatsapp: null,
  },
}

const sent: SubmittedDetails = {
  contactName: "Saida Marudio",
  relationship: "Mother",
  relationshipDescription: null,
  phone: "+255700000301",
  phoneAsSent: "0700 000 301",
  whatsapp: "+255700000311",
  whatsappAsSent: "0700 000 311",
  studentName: "Zuberi Marudio",
  className: "STD 4",
  enrollmentYear: 2027,
  dayOrBoarding: "Day",
  discountCode: null,
  fatherFullName: null,
}

describe("comparing a re-application with its lead", () => {

  it("never calls no code sent a match, so there is never an empty code to apply", () => {
    expect(compareFields(lead, sent, [], null, null).at(-1)).toMatchObject({ differed: false, matchesNow: false })
  })
})

describe("the father's full name (#421)", () => {
  const father = (rows: ReturnType<typeof compareFields>) => rows.find((row) => row.field === "father_full_name")

  it("matches as the Father's name check compares: case, spaces and punctuation ignored", () => {
    const rows = compareFields(lead, { ...sent, fatherFullName: "ALI  O'MAR MOHAMED" }, ["father_full_name"], null, "Ali Omar Mohamed")
    expect(father(rows)).toMatchObject({ differed: true, matchesNow: true })
  })
})

describe("what Apply writes", () => {
  it("writes a student field to the lead, alone", () => {
    expect(submittedChange("student_name", sent)).toEqual({ to: "lead", changes: { fullName: "Zuberi Marudio" } })
    expect(submittedChange("class_name", sent)).toEqual({ to: "lead", changes: { className: "STD 4" } })
    expect(submittedChange("enrollment_year", sent)).toEqual({ to: "lead", changes: { enrollmentYear: 2027 } })
    expect(submittedChange("day_or_boarding", sent)).toEqual({ to: "lead", changes: { dayOrBoarding: "Day" } })
  })

  it("writes a parent or guardian field to the contact, alone", () => {
    expect(submittedChange("contact_name", sent)).toEqual({ to: "contact", changes: { fullName: "Saida Marudio" } })
    expect(submittedChange("phone", sent)).toEqual({ to: "contact", changes: { phone: "+255700000301" } })
    expect(submittedChange("whatsapp", sent)).toEqual({ to: "contact", changes: { whatsapp: "+255700000311" } })
    // None sent, or the same as the phone, is stored as none.
    expect(submittedChange("whatsapp", { ...sent, whatsapp: null })).toEqual({ to: "contact", changes: { whatsapp: null } })
  })

  it("writes the relationship and its details together, whichever row is applied", () => {
    const other = { ...sent, relationship: "Other" as const, relationshipDescription: "Grandmother" }
    const both = { to: "contact", changes: { relationship: "Other", relationshipDescription: "Grandmother" } }
    expect(submittedChange("relationship", other)).toEqual(both)
    expect(submittedChange("relationship_description", other)).toEqual(both)
    expect(submittedChange("relationship", sent)).toEqual({
      to: "contact",
      changes: { relationship: "Mother", relationshipDescription: null },
    })
  })
})
