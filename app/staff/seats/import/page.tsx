import type { Metadata } from "next"

import { PageHeader, pageTitle } from "@/components/kit"
import { currentAdmissionYear } from "@/lib/school-calendar"

import { parseScheduleYear } from "../../fees/years"
import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { CurrentStudentImport } from "./current-student-import"

import "../seats.css"

export const metadata: Metadata = {
  title: pageTitle("Import current students"),
}

// The heads of school's import of the school's current students (#581,
// slice B2, prototype v24 "Import students"): the file, the check, the
// result with the new Admission Numbers, and undoing a wrong import. Into
// the Current admission year: last year's students move up into it. `year`
// may name a later year with a Fee schedule, as the database allows; the
// browser tests use one of their own.
export default async function ImportCurrentStudentsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("current_students.manage") || !staff.permissions.includes("leads.view")) return <StaffForbidden />
  const current = currentAdmissionYear()
  const asked = parseScheduleYear((await searchParams).year ?? "")
  const year = asked !== null && asked > current ? asked : current
  return (
    <>
      <PageHeader
        title="Import current students"
        trail={[{ label: "Seats", href: "/staff/seats" }]}
        subtitle={`For the heads of school. The students of ${year - 1} move up one class and take their seats for ${year}.`}
      />
      <CurrentStudentImport year={year} />
    </>
  )
}
