import type { Metadata } from "next"

import { PageHeader, pageTitle } from "@/components/kit"
import { currentAdmissionYear } from "@/lib/school-calendar"
import { getCurrentStudentImport, getCurrentStudentImportNumbers } from "@/lib/services/current-student-import"
import { createClient } from "@/utils/supabase/server"

import { parseScheduleYear } from "../../fees/years"
import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { CurrentStudentImport, type Reopened } from "./current-student-import"

import "../seats.css"

export const metadata: Metadata = {
  title: pageTitle("Import current students"),
}

// The heads of school's import of the school's current students (#581,
// slice B2, prototype v24 "Import students"): the file, the check, the
// result with the new Admission Numbers, and undoing a wrong import. Into
// the Current admission year: last year's students move up into it. `year`
// may name a later year with a Fee schedule, as the database allows; the
// browser tests use one of their own. `batch` reopens the result of an
// import made on this page (the address carries it once it is saved), so
// leaving the page does not lose its numbers or its undo; an import undone
// or not found shows the upload again.
async function reopened(batchId: string | undefined): Promise<Reopened | null> {
  if (!batchId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batchId)) return null
  const supabase = await createClient()
  const [batch, numbers] = await Promise.all([getCurrentStudentImport(supabase, batchId), getCurrentStudentImportNumbers(supabase, batchId)])
  if (!batch.ok || !batch.data || batch.data.year === null || !numbers.ok) return null
  const onFile = numbers.data.filter((each) => !each.withdrawn)
  if (onFile.length === 0) return null
  return {
    batchId: batch.data.id,
    fileName: batch.data.fileName,
    year: batch.data.year,
    created: onFile.length,
    seated: onFile.filter((each) => each.seated).length,
  }
}

export default async function ImportCurrentStudentsPage({ searchParams }: { searchParams: Promise<{ year?: string; batch?: string }> }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("current_students.manage") || !staff.permissions.includes("leads.view")) return <StaffForbidden title="Import current students" thing="importing current students" />
  const current = currentAdmissionYear()
  const params = await searchParams
  const asked = parseScheduleYear(params.year ?? "")
  // A reopened import keeps the year it was put on file for, even after the admission year moves on.
  const shown = await reopened(params.batch)
  const year = shown?.year ?? (asked !== null && asked > current ? asked : current)
  return (
    <>
      <PageHeader
        title="Import current students"
        trail={[{ label: "Seats", href: "/staff/seats" }]}
        subtitle={`For the heads of school. The students of ${year - 1} move up one class and take their seats for ${year}.`}
      />
      <CurrentStudentImport year={year} reopened={shown} />
    </>
  )
}
