import type { SupabaseClient } from "@supabase/supabase-js"

import type { InterviewFeeStatus, InterviewResult } from "./interviews"
import { isClosed, type DayOrBoarding, type LeadClass, type LeadClosure, type LeadStatus, type StudentGender } from "./leads"
import type { Result } from "./result"

// The Interviews screen's list: one enrollment year's interview
// registrations, all of them, so the screen can search, filter, sort and page
// them in the browser as staff type (Interviews revamp, prototype
// 1MpUKuX27V6pc1CS1z1URz v5). Everything is read on the caller's session, so
// row-level security decides what they see: staff with leads.view see every
// registration, anyone else sees none.

export type InterviewListItem = {
  id: string
  serialNumber: number
  // When the S/N was issued, an ISO timestamp.
  registeredAt: string
  lead: {
    id: string
    admissionNumber: string
    studentName: string
    className: LeadClass
    dayOrBoarding: DayOrBoarding
    gender: StudentGender | null
    status: LeadStatus
    closure: LeadClosure | null
    // Declined, Inactive or Archived. A closed lead stays on the list, so the
    // S/Ns run without gaps.
    closed: boolean
  }
  // The day of the interview ("YYYY-MM-DD"), result and score are all set or all empty.
  interviewDate: string | null
  result: InterviewResult | null
  score: number | null
  feeStatus: InterviewFeeStatus
}

type InterviewListRow = {
  id: string
  serial_number: number
  registered_at: string
  interview_date: string | null
  result: InterviewResult | null
  score: number | string | null
  fee_status: InterviewFeeStatus
  lead: {
    id: string
    admission_number: string
    student_name: string
    class_name: LeadClass
    day_or_boarding: DayOrBoarding
    gender: StudentGender | null
    status: LeadStatus
    closure: LeadClosure | null
  }
}

const INTERVIEW_LIST_COLUMNS =
  "id, serial_number, registered_at, interview_date, result, score, fee_status, lead:leads!inner(id, admission_number, student_name, class_name, day_or_boarding, gender, status, closure)"

// The API hands back at most 1,000 rows a request (supabase/config.toml,
// max_rows), so a year is read in chunks of that size.
export const INTERVIEW_CHUNK = 1000

// Every registration of an enrollment year, in S/N order. A smaller `chunk`
// is for tests.
export async function listYearInterviews(
  supabase: SupabaseClient,
  enrollmentYear: number,
  { chunk = INTERVIEW_CHUNK }: { chunk?: number } = {},
): Promise<Result<InterviewListItem[], "unavailable">> {
  const rows: InterviewListRow[] = []
  for (let from = 0; ; from += chunk) {
    const { data, error } = await supabase
      .from("interviews")
      .select(INTERVIEW_LIST_COLUMNS)
      .eq("serial_year", enrollmentYear)
      .order("serial_number", { ascending: true })
      .range(from, from + chunk - 1)
      .overrideTypes<InterviewListRow[], { merge: false }>()
    if (error) {
      console.error("Could not list interviews", error)
      return { ok: false, error: "unavailable" }
    }
    rows.push(...(data ?? []))
    if ((data ?? []).length < chunk) break
  }

  return {
    ok: true,
    data: rows.map((row) => ({
      id: row.id,
      serialNumber: row.serial_number,
      registeredAt: row.registered_at,
      interviewDate: row.interview_date,
      lead: {
        id: row.lead.id,
        admissionNumber: row.lead.admission_number,
        studentName: row.lead.student_name,
        className: row.lead.class_name,
        dayOrBoarding: row.lead.day_or_boarding,
        gender: row.lead.gender,
        status: row.lead.status,
        closure: row.lead.closure,
        closed: isClosed(row.lead),
      },
      result: row.result,
      score: row.score === null ? null : Number(row.score),
      feeStatus: row.fee_status,
    })),
  }
}

// The enrollment years that have interview registrations, oldest first, each
// with its number of registrations, for the year list. One call
// (interview_year_counts). Empty for anyone without leads.view.
export async function listInterviewYearCounts(
  supabase: SupabaseClient,
): Promise<Result<{ year: number; count: number }[], "unavailable">> {
  const { data, error } = await supabase.rpc("interview_year_counts")
  // 42501: not granted, as for someone signed out. They see no years.
  if (error?.code === "42501") return { ok: true, data: [] }
  if (error) {
    console.error("Could not count the interview years", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as { enrollment_year: number; interview_count: number | string }[]).map((row) => ({
      year: Number(row.enrollment_year),
      count: Number(row.interview_count),
    })),
  }
}
