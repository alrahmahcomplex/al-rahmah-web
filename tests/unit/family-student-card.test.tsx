import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("@/app/staff/applicants/[id]/interview-actions", () => ({ registerInterview: vi.fn() }))
vi.mock("@/app/staff/applicants/[id]/gender-sheet", () => ({ GenderSheet: () => null }))
vi.mock("@/app/staff/_delete-records/delete-sheet", () => ({ DeleteRecordButton: () => null }))
vi.mock("@/app/staff/family/name-sheet", () => ({ NameSheet: () => null }))
vi.mock("@/app/staff/family/detail-sheets", () => ({ ClassSheet: () => null, BoardingSheet: () => null, SchoolSheet: () => null }))

import { StudentCard } from "@/app/staff/family/student-card"
import type { Lead } from "@/lib/services/leads"

// One student on the Family page (#512). From a record (#514) the page also
// lists current students (#581), whose class changes only through Move.

const lead = (currentStudent: boolean): Lead => ({
  id: "lead",
  admissionNumber: "ARC-2026-0001",
  studentName: "NEEMA JUMA MRISHO",
  className: "STD 3",
  enrollmentYear: 2026,
  dayOrBoarding: "Day",
  gender: null,
  status: "Enrolled",
  closure: null,
  visitDate: null,
  returningFamily: false,
  initiallyDeclined: false,
  currentStudent,
  contact: null,
})

const card = (currentStudent: boolean) =>
  render(
    <StudentCard
      student={{ lead: lead(currentStudent), father: "JUMA MRISHO", lastNameFrom: null, previousSchool: null, interview: "none", compareWith: null }}
      canEdit
      sees={["primary"]}
    />,
  )

describe("StudentCard", () => {
  it("offers Change the class to an applicant", () => {
    card(false)
    expect(screen.getByRole("button", { name: "Change the class of NEEMA JUMA MRISHO" })).toBeTruthy()
  })

  it("offers no class change to a current student, whose class the database keeps", () => {
    card(true)
    expect(screen.queryByRole("button", { name: "Change the class of NEEMA JUMA MRISHO" })).toBeNull()
    expect(screen.getByRole("button", { name: "Change day or boarding of NEEMA JUMA MRISHO" })).toBeTruthy()
  })
})
