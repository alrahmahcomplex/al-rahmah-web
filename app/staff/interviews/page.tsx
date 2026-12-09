import type { Metadata } from "next"
import { cookies } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE } from "@/components/kit/shell/cookies"
import { currentAdmissionYear, tanzaniaToday } from "@/lib/school-calendar"
import { listInterviewYearCounts, listYearInterviews } from "@/lib/services/interview-list"
import { listYearReleaseStatus } from "@/lib/services/result-release"
import { createClient } from "@/utils/supabase/server"

import { closedState } from "../applicants/[id]/closed-state"
import { NoAccessPage } from "../no-access/no-access-page"
import { accessNeeds, opensStudentPage } from "../no-access/needs"
import { requireStaff } from "../session"
import { defaultInterviewYear, parseYear, type BoardRow } from "./board"
import { InterviewsBoard } from "./interviews-board"
import { interviewRows } from "./rows"
import "./interviews.css"

export const metadata: Metadata = {
  title: pageTitle("Interviews"),
}

// Every interview registration of an enrollment year, newest first, searched,
// filtered and sorted in the browser (prototype 1MpUKuX27V6pc1CS1z1URz v5).
// The server reads the year; the rest of the address is the list's.
export default async function InterviewsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) {
    return (
      <NoAccessPage
        title="Interviews"
        thing="interviews"
        page="interviews"
        needs={accessNeeds(staff)}
        unavailable={
          <Note tone="bad" role="alert">
            Interviews could not be loaded. Try again in a moment.
          </Note>
        }
      />
    )
  }

  const supabase = await createClient()
  const asked = parseYear((await searchParams).year)
  // The year's list and its release statuses (the Result sent column) are
  // read together, beside the year list when the address names the year.
  const readYear = (year: number) => Promise.all([listYearInterviews(supabase, year), listYearReleaseStatus(supabase, year)])
  const [counted, askedYear] = await Promise.all([listInterviewYearCounts(supabase), asked === undefined ? null : readYear(asked)])
  if (!counted.ok) return <Unavailable />

  const years = counted.data.map((each) => each.year)
  const year = asked ?? defaultInterviewYear(years, currentAdmissionYear())
  const [list, statuses] = askedYear ?? (await readYear(year))
  if (!list.ok || !statuses.ok) return <Unavailable />

  const rows: BoardRow[] = interviewRows(list.data, statuses.data).map((interview) => ({
    id: interview.id,
    leadId: interview.lead.id,
    serialNumber: interview.serialNumber,
    admissionNumber: interview.lead.admissionNumber,
    studentName: interview.lead.studentName,
    className: interview.lead.className,
    dayOrBoarding: interview.lead.dayOrBoarding,
    registeredOn: tanzaniaToday(new Date(interview.registeredAt)),
    result: interview.result,
    score: interview.score,
    feeStatus: interview.feeStatus,
    sentOn: interview.sentOn,
    readyToSend: interview.readyToSend,
    closed: interview.lead.closed ? { text: closedState(interview.lead), declined: interview.lead.status === "Declined" } : null,
  }))

  // The year on show is offered even when it has no registrations, so the
  // year list always says which one is open.
  const offered = [...new Set([...years, year])].sort((a, b) => a - b)
  const counts = new Map(counted.data.map((each) => [each.year, each.count]))

  return (
    <InterviewsBoard
      year={year}
      years={offered.map((each) => ({ year: each, count: each === year ? rows.length : (counts.get(each) ?? 0) }))}
      rows={rows}
      today={tanzaniaToday()}
      canRecord={staff.permissions.includes("interviews.record")}
      canMarkFee={staff.permissions.includes("interview_payments.record")}
      canSend={staff.permissions.includes("results.send")}
      savedRows={parseRows((await cookies()).get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
    />
  )
}

function Unavailable() {
  return (
    <>
      <PageHeader title="Interviews" />
      <Note tone="bad" role="alert">
        Interviews could not be loaded. Try again in a moment.
      </Note>
    </>
  )
}
