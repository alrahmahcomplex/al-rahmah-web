import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionYears, type AdmissionParent } from "@/lib/admission-form"
import { submitAdmissionForm } from "@/lib/services/admission-form"
import { type StudentGender } from "@/lib/services/leads"

import {
  asSystem,
  inRolledBackTransaction,
  secretClient,
  unusedAdmissionNumber,
} from "../support/db"

// Boy or girl on each child (#449, slice 1), through the services and the
// database against local Supabase. Every name and phone is made up.

const [, nextYear] = admissionYears()

// A leading 069 keeps it clear of the seeded numbers and the other suites.
const phone = () => `069${String(randomInt(0, 10_000_000)).padStart(7, "0")}`
const stored = (local: string) => `+255${local.slice(1)}`

async function genderOf(leadId: string): Promise<StudentGender | null> {
  const { rows } = await inRolledBackTransaction((sql) =>
    sql.query<{ gender: StudentGender | null }>("select gender from public.leads where id = $1", [leadId]),
  )
  return rows[0].gender
}

// A child already on file, written as the system actor, with or without an
// answer and in any status: STD 3, Day, Mother.
async function onFile(
  gender: StudentGender | null,
  status: "Visited" | "Declined" = "Visited",
  closure: "Inactive" | "Archived" | null = null,
) {
  const parent: AdmissionParent = { fullName: "Mama Jinsia", relationship: "Mother", phone: phone() }
  const studentName = `Mtoto Jinsia ${randomUUID().slice(0, 8)}`
  const admissionNumber = await unusedAdmissionNumber()
  const id = await asSystem(async (sql) => {
    const contact = await sql.query<{ id: string }>(
      `insert into public.guardian_contacts (full_name, phone, origin)
       values ($1, $2, 'admission_form') returning id`,
      [parent.fullName, stored(parent.phone)],
    )
    const lead = await sql.query<{ id: string }>(
      `insert into public.leads (
         admission_number, student_name, class_name, enrollment_year, day_or_boarding,
         status, visit_date, guardian_contact_id, declined_reason, status_before_decline, gender,
         closure, closure_reason, custodian_relationship
       ) values ($1, $2, 'STD 3', $3, 'Day', $4, '2026-09-01', $5, $6, $7, $8, $9, $10, 'Mother') returning id`,
      [
        admissionNumber,
        studentName,
        nextYear,
        status,
        contact.rows[0].id,
        status === "Declined" ? "Family changed plans" : null,
        status === "Declined" ? "Visited" : null,
        gender,
        closure,
        closure === null ? null : "No longer pursuing admission",
      ],
    )
    return lead.rows[0].id
  })
  return { id, admissionNumber, studentName, parent }
}

async function sendAgain(lead: Awaited<ReturnType<typeof onFile>>, gender?: StudentGender) {
  const sent = await submitAdmissionForm(secretClient(), {
    submissionKey: randomUUID(),
    parent: lead.parent,
    children: [
      { fullName: lead.studentName, className: "STD 3", enrollmentYear: nextYear, dayOrBoarding: "Day", ...(gender ? { gender } : {}) },
    ],
  })
  if (!sent.ok) throw new Error(`form failed: ${JSON.stringify(sent.error)}`)
  // The child on file, not a new lead.
  expect(sent.data[0].admissionNumber).toBe(lead.admissionNumber)
}

describe("a Re-application", () => {
  test("never overwrites an answer already there", async () => {
    const lead = await onFile("Boy")
    await sendAgain(lead, "Girl")
    expect(await genderOf(lead.id)).toBe("Boy")
  })
})
