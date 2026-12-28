import type { SupabaseClient } from "@supabase/supabase-js"

import type { FeeDiscountKind } from "./discounts"
import type { DayOrBoarding, LeadClass, LeadClosure, StudentGender } from "./leads"
import type { Result } from "./result"

// The Enrollments screen's list (#825): one Enrollment year's students who are
// Enrolled, or who hold a First instalment or Deposit Seat priority. One call
// (year_enrollments) answers the whole year, only for the caller's schools
// (ADR 0011). The database leaves the money out for anyone without
// payments.view, so `money` is null for them, `status` never says which Seat
// priority, and nothing here can tell the browser more.

/** Without payments.view: Enrolled or Holding a seat. */
export type EnrollmentStatus = "Enrolled" | "First instalment" | "Deposit" | "Holding a seat"

export type EnrolledBy = "payment" | "academic_year_start" | "fee_waived" | "import"

/** What the student's record says of the School fee. Whole TZS; null in a year with no Fee schedule. */
export type EnrollmentMoney = {
  /** What enrolled the student; null while they hold a seat. */
  enrolledBy: EnrolledBy | null
  /** After the discount. */
  schoolFee: number | null
  discount: { kind: FeeDiscountKind; percent: number } | null
  totalPaid: number | null
  /** Below zero when the family has paid more than the School fee now is. */
  balance: number | null
  /** The first instalment Total paid does not cover; null when nothing is owed. */
  next: { number: 1 | 2 | 3; due: string } | null
}

export type EnrollmentListItem = {
  leadId: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  dayOrBoarding: DayOrBoarding
  gender: StudentGender | null
  /** The stream's own name, or its class when it has no label; null while the student waits for one. */
  stream: string | null
  closure: LeadClosure | null
  /** Imported as Enrolled from the school's workbook. */
  imported: boolean
  status: EnrollmentStatus
  /** The day ("YYYY-MM-DD") the student reached the status; without payments.view, a seat's is the day it was first held. */
  since: string | null
  money: EnrollmentMoney | null
}

export type YearEnrollments = {
  hasSchedule: boolean
  /** The names of the year's streams in the caller's schools. */
  streams: string[]
  /** The newest student first. */
  students: EnrollmentListItem[]
}

type StudentRow = {
  lead_id: string
  admission_number: string
  student_name: string
  class_name: LeadClass
  day_or_boarding: DayOrBoarding
  gender: StudentGender | null
  stream: string | null
  closure: LeadClosure | null
  imported: boolean
  status: EnrollmentStatus
  since: string | null
  // Only with payments.view.
  enrolled_by?: EnrolledBy | null
  school_fee?: number | null
  discount?: FeeDiscountKind | null
  discount_percent?: number | null
  total_paid?: number | null
  balance?: number | null
  next_instalment?: 1 | 2 | 3 | null
  next_due?: string | null
}

function moneyOf(row: StudentRow): EnrollmentMoney | null {
  if (!("total_paid" in row)) return null
  return {
    enrolledBy: row.enrolled_by ?? null,
    schoolFee: row.school_fee ?? null,
    discount: row.discount ? { kind: row.discount, percent: row.discount_percent! } : null,
    totalPaid: row.total_paid ?? null,
    balance: row.balance ?? null,
    next: row.next_instalment ? { number: row.next_instalment, due: row.next_due! } : null,
  }
}

/** An Enrollment year's list. Needs leads.view. */
export async function listYearEnrollments(supabase: SupabaseClient, enrollmentYear: number): Promise<Result<YearEnrollments, "forbidden" | "unavailable">> {
  const { data, error } = await supabase.rpc("year_enrollments", { schedule_year: enrollmentYear })
  if (error) {
    // 42501: signed out, or the secret key, which may not call it at all.
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not list the enrollments", error)
    return { ok: false, error: "unavailable" }
  }
  const answer = data as { has_schedule: boolean; streams: string[]; students: StudentRow[] }
  return {
    ok: true,
    data: {
      hasSchedule: answer.has_schedule,
      streams: answer.streams,
      students: answer.students.map((row) => ({
        leadId: row.lead_id,
        admissionNumber: row.admission_number,
        studentName: row.student_name,
        className: row.class_name,
        dayOrBoarding: row.day_or_boarding,
        gender: row.gender,
        stream: row.stream,
        closure: row.closure,
        imported: row.imported,
        status: row.status,
        since: row.since,
        money: moneyOf(row),
      })),
    },
  }
}

/** A student's custodian: null when none is on file. `phone` is there only when it was asked for. */
export type EnrollmentCustodian = { name: string | null; phone?: string | null }

/**
 * The custodians of an Enrollment year's list, by lead id, in one read (#826). Needs leads.view, and `phones` needs
 * leads.export: the database refuses it to anyone else. For Export and Print's Full table, never for the page.
 */
export async function listYearCustodians(
  supabase: SupabaseClient,
  enrollmentYear: number,
  { phones }: { phones: boolean },
): Promise<Result<ReadonlyMap<string, EnrollmentCustodian>, "forbidden" | "unavailable">> {
  const { data, error } = await supabase.rpc("enrollment_custodians", { schedule_year: enrollmentYear, with_phones: phones })
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not list the enrollments' custodians", error)
    return { ok: false, error: "unavailable" }
  }
  const rows = data as { lead_id: string; custodian_name: string | null; custodian_phone?: string | null }[]
  return {
    ok: true,
    data: new Map(rows.map((row) => [row.lead_id, { name: row.custodian_name, ...("custodian_phone" in row && { phone: row.custodian_phone }) }])),
  }
}

/** The Enrollment years with anyone on the list, oldest first, each with how many. Needs leads.view. */
export async function listEnrollmentYearCounts(supabase: SupabaseClient): Promise<Result<{ year: number; count: number }[], "forbidden" | "unavailable">> {
  const { data, error } = await supabase.rpc("enrollment_year_counts")
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not count the enrollment years", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as { enrollment_year: number; student_count: number | string }[]).map((row) => ({
      year: Number(row.enrollment_year),
      count: Number(row.student_count),
    })),
  }
}
