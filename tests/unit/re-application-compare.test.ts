import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { compareFields, foldsAway, reopeningHref } from "@/app/staff/re-applications/[id]/compare"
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

describe("which fields fold under the matching fields", () => {
  it("folds what matched on arrival, the fields with nothing to compare included", () => {
    const rows = compareFields(lead, sent, ["class_name", "whatsapp"], null, null)
    expect(rows.filter((row) => !foldsAway(row)).map((row) => row.field)).toEqual(["class_name", "whatsapp"])
    // No Discount code sent and no father's name asked for: both fold, though neither "matches".
    const code = rows.find((row) => row.field === "discount_code")!
    expect([code.matchesNow, foldsAway(code)]).toEqual([false, true])
    expect(foldsAway(rows.find((row) => row.field === "father_full_name")!)).toBe(true)
  })

  it("folds the Discount code when none was sent, though the lead holds a Referral code", () => {
    const rows = compareFields(lead, sent, ["class_name"], "ABC12", null)
    const code = rows.find((row) => row.field === "discount_code")!
    expect([code.stored, code.sent, foldsAway(code)]).toEqual(["ABC12", "None", true])
  })

  it("keeps in view a field the lead changed after the form arrived", () => {
    const rows = compareFields({ ...lead, dayOrBoarding: "Boarding" }, sent, ["class_name"], null, null)
    expect(foldsAway(rows.find((row) => row.field === "day_or_boarding")!)).toBe(false)
  })
})

describe("comparing a re-application with its lead", () => {
  it("shows every field stored and sent, side by side, in the form's order", () => {
    const rows = compareFields(lead, sent, ["class_name", "whatsapp"], null, null)
    expect(rows.map((row) => [row.label, row.stored, row.sent])).toEqual([
      ["Student name", "Zuberi Marudio", "Zuberi Marudio"],
      ["Father’s full name", "", "Not sent"],
      ["Class", "STD 3", "STD 4"],
      ["Enrollment year", "2027", "2027"],
      ["Day or boarding", "Day", "Day"],
      ["Parent or guardian name", "Saida Marudio", "Saida Marudio"],
      ["Relationship", "Mother", "Mother"],
      ["Relationship details", "None", "None"],
      ["Phone", "+255 700 000 301", "+255 700 000 301"],
      ["WhatsApp", "Same as phone", "+255 700 000 311"],
      ["Discount code", "None", "None"],
    ])
  })

  it("highlights exactly the fields that differed on arrival, so the count matches the queue's", () => {
    const differing = ["class_name", "relationship", "relationship_description", "whatsapp"] as const
    const rows = compareFields(lead, sent, [...differing], null, null)
    expect(rows.filter((row) => row.differed).map((row) => row.field)).toEqual(differing)
  })

  it("says when a field that differed now matches the lead, once it is applied or corrected", () => {
    const applied = { ...lead, className: "STD 4" as const }
    const classRow = compareFields(applied, sent, ["class_name", "whatsapp"], null, null).find((row) => row.field === "class_name")
    expect(classRow).toMatchObject({ differed: true, matchesNow: true })
    const whatsappRow = compareFields(applied, sent, ["class_name", "whatsapp"], null, null).find((row) => row.field === "whatsapp")
    expect(whatsappRow).toMatchObject({ differed: true, matchesNow: false })
  })

  it("shows a number as the family typed it when that reads differently", () => {
    const rows = compareFields(lead, sent, [], null, null)
    expect(rows.find((row) => row.field === "phone")?.typedAs).toBe("0700 000 301")
    expect(rows.find((row) => row.field === "whatsapp")?.typedAs).toBe("0700 000 311")
    const plain = compareFields(lead, { ...sent, phoneAsSent: "+255 700 000 301" }, [], null, null)
    expect(plain.find((row) => row.field === "phone")?.typedAs).toBeNull()
  })

  it("compares an Other relationship's details", () => {
    const other = { ...lead, contact: { ...lead.contact!, relationship: "Other" as const, relationshipDescription: "Aunt" } }
    const rows = compareFields(other, { ...sent, relationship: "Other", relationshipDescription: "Grandmother" }, [
      "relationship_description",
    ], null, null)
    expect(rows.find((row) => row.field === "relationship")).toMatchObject({ stored: "Other", matchesNow: true })
    expect(rows.find((row) => row.field === "relationship_description")).toMatchObject({
      stored: "Aunt",
      sent: "Grandmother",
      differed: true,
      matchesNow: false,
    })
  })

  it("compares the Discount code sent with the lead's Referral code", () => {
    const withCode = { ...sent, discountCode: "BJN-402" }
    expect(compareFields(lead, withCode, ["discount_code"], "ZNM-401", null).at(-1)).toMatchObject({
      field: "discount_code",
      label: "Discount code",
      stored: "ZNM-401",
      sent: "BJN-402",
      differed: true,
      matchesNow: false,
    })
    expect(compareFields(lead, withCode, ["discount_code"], null, null).at(-1)).toMatchObject({ stored: "None", sent: "BJN-402" })
  })

  it("says the Discount code matches now once the lead holds it", () => {
    const withCode = { ...sent, discountCode: "BJN-402" }
    expect(compareFields(lead, withCode, ["discount_code"], "BJN-402", null).at(-1)).toMatchObject({ differed: true, matchesNow: true })
  })

  it("never calls no code sent a match, so there is never an empty code to apply", () => {
    expect(compareFields(lead, sent, [], null, null).at(-1)).toMatchObject({ differed: false, matchesNow: false })
  })
})

describe("the father's full name (#421)", () => {
  const father = (rows: ReturnType<typeof compareFields>) => rows.find((row) => row.field === "father_full_name")

  it("shows the name sent under Student name, beside the lead's", () => {
    const rows = compareFields(lead, { ...sent, fatherFullName: "ALI OMAR MOHAMED" }, ["father_full_name"], null, "ALI HASSAN MOHAMED")
    expect(rows[1]).toMatchObject({
      field: "father_full_name",
      label: "Father’s full name",
      stored: "ALI HASSAN MOHAMED",
      sent: "ALI OMAR MOHAMED",
      differed: true,
      matchesNow: false,
      storedMissing: false,
      sentNote: null,
    })
  })

  it("matches as the Father's name check compares: case, spaces and punctuation ignored", () => {
    const rows = compareFields(lead, { ...sent, fatherFullName: "ALI  O'MAR MOHAMED" }, ["father_full_name"], null, "Ali Omar Mohamed")
    expect(father(rows)).toMatchObject({ differed: true, matchesNow: true })
  })

  it("says Not recorded yet when the lead holds no father's name", () => {
    const rows = compareFields(lead, { ...sent, fatherFullName: "ALI HASSAN MOHAMED" }, ["father_full_name"], null, null)
    expect(father(rows)).toMatchObject({ storedMissing: true, matchesNow: false })
    // Never folded, even on a re-application from before it was counted as differing.
    const unflagged = compareFields(lead, { ...sent, fatherFullName: "ALI HASSAN MOHAMED" }, [], null, null)
    expect(foldsAway(father(unflagged)!)).toBe(false)
  })

  it("says why a form sent before the three names sent none, which never matches or applies", () => {
    const rows = compareFields(lead, sent, [], null, "ALI HASSAN MOHAMED")
    expect(father(rows)).toMatchObject({
      sent: "Not sent",
      sentNote: "Sent before the form asked for the father’s three names.",
      differed: false,
      matchesNow: false,
    })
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

describe("Request reopening from a re-application", () => {
  it("links to the lead's reopen page with only the lead id and the re-application id", () => {
    const href = reopeningHref("1ead0000-0000-4000-8000-000000000005", "a0a0a0a0-0000-4000-8000-000000000001")
    expect(href).toBe(
      "/staff/applicants/1ead0000-0000-4000-8000-000000000005/reopen?source=re_application&re_application=a0a0a0a0-0000-4000-8000-000000000001",
    )
    const url = new URL(href, "http://localhost")
    expect([...url.searchParams.keys()]).toEqual(["source", "re_application"])
  })
})
