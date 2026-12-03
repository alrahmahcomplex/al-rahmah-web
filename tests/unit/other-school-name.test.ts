import { describe, expect, it } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"

import { completeAdmissionVisit, registerStudents, type CheckInStudent, type RegistrationStudent } from "@/lib/services/leads"

// The school split at the desk (part 6c, #621): a save refused no_access with
// a student number is a father's-name change that would reach a brother or
// sister in the other school (save_sibling_choice adds the number); without
// one it is the plain No access.

const refusing = (details: string) => ({ rpc: async () => ({ data: null, error: { message: "no_access", details } }) }) as unknown as SupabaseClient

const student = {
  firstName: "NEEMA",
  fatherFirst: "JUMA",
  fatherMiddle: "SALIM",
  fatherLast: "MRISHO",
  className: "STD 1",
  enrollmentYear: 2027,
  dayOrBoarding: "Day",
  custodian: { person: 1, relationship: "Mother" },
} as RegistrationStudent
const visitor = { leadId: "L1", firstName: "NEEMA", fatherFirst: "JUMA", fatherMiddle: "SALIM", fatherLast: "MRISHO", custodian: { person: 1, relationship: "Mother" } } as CheckInStudent
const people = [{ contactId: "C1" }]

describe("a refusal naming a student", () => {
  it("is the other-school name refusal, at registration and at check-in", async () => {
    const naming = refusing('{"school": "secondary", "student": 2}')
    expect(await registerStudents(naming, { visitDate: "2026-12-03", people, students: [student] })).toEqual({
      ok: false,
      error: { kind: "other-school-name", student: 2 },
    })
    expect(await completeAdmissionVisit(naming, { visitDate: "2026-12-03", people, students: [visitor] })).toEqual({
      ok: false,
      error: { kind: "other-school-name", student: 2 },
    })
  })

  it("without a student number is the plain No access", async () => {
    expect(await registerStudents(refusing('{"school": "secondary"}'), { visitDate: "2026-12-03", people, students: [student] })).toEqual({
      ok: false,
      error: "no_access",
      school: "secondary",
    })
  })
})
