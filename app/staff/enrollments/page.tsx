import type { Metadata } from "next"
import { cookies } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE, listViewCookie } from "@/components/kit/shell/cookies"
import { parseYear } from "@/lib/list-board"
import { currentAdmissionYear, tanzaniaToday } from "@/lib/school-calendar"
import { listEnrollmentYearCounts, listYearEnrollments } from "@/lib/services/enrollment-list"
import { createClient } from "@/utils/supabase/server"

import { seenRows } from "../_table/seen-rows"
import { defaultInterviewYear } from "../interviews/board"
import { NoAccessPage } from "../no-access/no-access-page"
import { accessNeeds, opensStudentPage, schoolsSeen } from "../no-access/needs"
import { requireStaff } from "../session"
import { boardRows, enrollmentsTable } from "./board"
import { EnrollmentsBoard } from "./enrollments-board"

export const metadata: Metadata = {
  title: pageTitle("Enrollments"),
}

// A save of many changed students runs through this page's action (#827).
export const maxDuration = 60

// Every student of an Enrollment year who is Enrolled or holds a seat by a
// payment, newest first, searched, filtered and sorted in the browser on the
// standard table (#825, prototype v6), and changed in place by staff who hold
// leads.edit (#827). The server reads the year;
// the rest of the address is the list's. The database leaves the money out
// for staff without payments.view, and the table they get has no column for it.
export default async function EnrollmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) {
    return (
      <NoAccessPage
        title="Enrollments"
        thing="enrollments"
        page="enrollments"
        needs={accessNeeds(staff)}
        unavailable={
          <Note tone="bad" role="alert">
            Enrollments could not be loaded. Try again in a moment.
          </Note>
        }
      />
    )
  }

  const supabase = await createClient()
  const asked = parseYear((await searchParams).year)
  // The year list and the year's students are read together when the address names the year.
  const [counted, askedYear] = await Promise.all([listEnrollmentYearCounts(supabase), asked === undefined ? null : listYearEnrollments(supabase, asked)])
  if (!counted.ok) return <Unavailable />

  const years = counted.data.map((each) => each.year)
  const year = asked ?? defaultInterviewYear(years, currentAdmissionYear())
  const list = askedYear ?? (await listYearEnrollments(supabase, year))
  if (!list.ok) return <Unavailable />

  const money = staff.permissions.includes("payments.view")
  const { students, streams, hasSchedule } = list.data
  const table = enrollmentsTable({ money, streams })
  const rows = seenRows(table, staff, boardRows(students))

  // The year on show is offered even when no one is on its list, so the year list always says which one is open.
  const offered = [...new Set([...years, year])].sort((a, b) => a - b)
  const counts = new Map(counted.data.map((each) => [each.year, each.count]))
  const jar = await cookies()

  return (
    <EnrollmentsBoard
      year={year}
      years={offered.map((each) => ({ year: each, count: each === year ? rows.length : (counts.get(each) ?? 0) }))}
      rows={rows}
      streams={streams}
      hasSchedule={hasSchedule}
      today={tanzaniaToday()}
      sees={schoolsSeen(staff)}
      permissions={staff.permissions}
      savedRows={parseRows(jar.get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      savedView={jar.get(listViewCookie(table.viewKey ?? table.key))?.value}
    />
  )
}

function Unavailable() {
  return (
    <>
      <PageHeader title="Enrollments" />
      <Note tone="bad" role="alert">
        Enrollments could not be loaded. Try again in a moment.
      </Note>
    </>
  )
}
