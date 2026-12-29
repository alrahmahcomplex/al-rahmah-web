import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"

import type { InterviewFeeStatus, InterviewResult } from "./interviews"
import type { DayOrBoarding, LeadClass, StudentGender } from "./leads"
import { noAccess, type NoAccess } from "./no-access"
import type { Result } from "./result"

// Saving the standard table's changed cells (#796, spec #794), the School
// fee a change would give, and who last changed a cell. The database decides
// everything (save_lead_cells, preview_lead_fee, lead_cell_change); these
// calls only translate what it answers.

// The cells the table edits, and what each holds. Dates are YYYY-MM-DD.
export type LeadCellValues = {
  class_name: LeadClass
  day_or_boarding: DayOrBoarding
  gender: StudentGender | null
  interviewed_on: string | null
  result: InterviewResult | null
  score: number | null
  interview_fee: InterviewFeeStatus
  // A staff member's id, or null when not assigned.
  assignee: string | null
  // The open follow-up's date, or null when none is planned.
  follow_up_on: string | null
}

export type LeadCellField = keyof LeadCellValues

// One changed cell: what the screen showed (`from`) and the new value.
export type LeadCellChange = {
  [F in LeadCellField]: { field: F; from: LeadCellValues[F]; to: LeadCellValues[F] } & (F extends "follow_up_on"
    ? // Why an open follow-up moves to another date, 3 to 500 characters. A first follow-up takes none.
      { reason?: string | null }
    : unknown)
}[LeadCellField]

export type CellRefusal =
  // Someone changed it since the screen showed `from`.
  | "stale"
  // The student is Declined, Inactive or Archived.
  | "closed"
  | "not_permitted"
  | "duplicate"
  // The save refused the value; `reason` says why.
  | "invalid"
  // Another cell saved with it was refused.
  | "partner_refused"
  // A Class or Day or boarding that would end the enrolment, from the
  // Enrollments table only (saveEnrollmentCells).
  | "ends_enrolment"
  | "failed"

export type CellOutcome =
  | { field: LeadCellField; outcome: "saved" }
  | {
      field: LeadCellField
      outcome: "refused"
      code: CellRefusal
      // For invalid: the save's own refusal, such as score_out_of_range,
      // date_before_registration, incomplete or not_assignable; for a
      // follow-up, what was refused of it: due_on or reason.
      reason?: string
      // For stale: the value now, for a caller with leads.view; an assignee by name.
      now?: unknown
    }

export type SavedCells = {
  // One per change, in the order sent.
  cells: CellOutcome[]
  // The assignee a Class change removed, by name, or null.
  assigneeCleared: string | null
}

export type SaveCellsError = "forbidden" | "not_found" | "invalid" | "unavailable"

// Saves one student's changed cells. `interviewId` is the interview row the
// cells sit on, and may be null when no interview cell changed. Each group of
// cells (Day or boarding; Gender; Interviewed, Result and Score; Interview
// fee; Class; Assignee; Follow-up) saves whole or not at all, so the answer
// can mix saved and refused cells. Each group needs today's permission:
// leads.edit, interviews.record (and visits.record for an Applied student),
// interview_payments.record, leads.assign or follow_ups.record.
export async function saveLeadCells(
  supabase: SupabaseClient,
  leadId: string,
  interviewId: string | null,
  changes: LeadCellChange[],
): Promise<Result<SavedCells, SaveCellsError> | NoAccess> {
  return savedCells(await supabase.rpc("save_lead_cells", { lead_id: leadId, interview_id: interviewId, changes }))
}

// Saves one student's changed Class, Day or boarding and Gender from the
// Enrollments table (#827), as saveLeadCells does, except that a Class or Day
// or boarding that would end the enrolment of a student who is Enrolled now
// is refused with ends_enrolment, and nothing of it is written. The refusal
// never holds an amount. Needs leads.edit.
export async function saveEnrollmentCells(supabase: SupabaseClient, leadId: string, changes: LeadCellChange[]): Promise<Result<SavedCells, SaveCellsError> | NoAccess> {
  return savedCells(await supabase.rpc("save_enrollment_cells", { lead_id: leadId, changes }))
}

function savedCells({ data, error }: { data: unknown; error: PostgrestError | null }): Result<SavedCells, SaveCellsError> | NoAccess {
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "invalid") return { ok: false, error: "invalid" }
    console.error("Could not save table cells", error)
    return { ok: false, error: "unavailable" }
  }
  const row = data as { cells: CellOutcome[]; assignee_cleared: string | null }
  return { ok: true, data: { cells: row.cells, assigneeCleared: row.assignee_cleared ?? null } }
}

export type FeePreview = {
  // False while the year has no Fee schedule: there is no fee to show.
  hasSchedule: boolean
  // Whether the School fee would change.
  changes: boolean
  // Whole TZS, now and after; null without payments.view.
  schoolFee: number | null
  schoolFeeAfter: number | null
  // The assignee a Class change would remove (their role can't see the new
  // school), by name, or null.
  assigneeCleared: string | null
}

export type FeePreviewError = "forbidden" | "not_found" | "lead_closed" | "invalid" | "unavailable"

// The School fee an unsaved Class or Day or boarding would give the student,
// writing nothing. A null keeps the student's own. Needs leads.view; the
// amounts need payments.view too.
export async function previewLeadFee(
  supabase: SupabaseClient,
  leadId: string,
  { className = null, dayOrBoarding = null }: { className?: LeadClass | null; dayOrBoarding?: DayOrBoarding | null },
): Promise<Result<FeePreview, FeePreviewError> | NoAccess> {
  const { data, error } = await supabase.rpc("preview_lead_fee", {
    lead_id: leadId,
    class_name: className,
    day_or_boarding: dayOrBoarding,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "lead_closed" || error.message === "invalid") return { ok: false, error: error.message }
    console.error("Could not preview a School fee", error)
    return { ok: false, error: "unavailable" }
  }
  const row = data as { has_schedule: boolean; changes: boolean; school_fee: number | null; school_fee_after: number | null; assignee_cleared?: string | null }
  return {
    ok: true,
    data: {
      hasSchedule: row.has_schedule === true,
      changes: row.changes === true,
      schoolFee: row.school_fee ?? null,
      schoolFeeAfter: row.school_fee_after ?? null,
      assigneeCleared: row.assignee_cleared ?? null,
    },
  }
}

export type EnrolmentCell = "class_name" | "day_or_boarding"
export type EnrolmentChange = { leadId: string; className: LeadClass; dayOrBoarding: DayOrBoarding }
export type EnrolmentEndError = "forbidden" | "invalid" | "unavailable"

// The most students to give one previewEnrolmentEnds call. The database takes
// 100; half of that leaves it well inside the time a staff call may run (8s).
export const MOST_ENROLMENT_ENDS = 50

// Which of each student's unsaved Class and Day or boarding saveEnrollmentCells
// would refuse for ending the enrolment, in the order asked, writing nothing.
// Null for a student who can't be found or is in a school the caller can't
// see. Needs leads.edit, not payments.view: the answer never holds an amount.
export async function previewEnrolmentEnds(supabase: SupabaseClient, changes: readonly EnrolmentChange[]): Promise<Result<(EnrolmentCell[] | null)[], EnrolmentEndError>> {
  const { data, error } = await supabase.rpc("enrollment_changes_end", {
    changes: changes.map(({ leadId, className, dayOrBoarding }) => ({ lead_id: leadId, class_name: className, day_or_boarding: dayOrBoarding })),
  })
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "invalid" || error.code === "22P02") return { ok: false, error: "invalid" }
    console.error("Could not check whether changes end the enrolment", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: data as (EnrolmentCell[] | null)[] }
}

export type CellChange = {
  changedAt: string
  // staff, public_form, workbook_import or system.
  actorKind: string
  // The staff member's name, or null when no staff member made it.
  staffName: string | null
  // The value it was given, as the database stores it; an assignee by name.
  value: unknown
}

export type CellChangeError = "forbidden" | "not_found" | "invalid" | "unavailable"

// The newest change of one cell: when, who and the value, or null when none
// is on record. For a refused cell. Needs leads.view. `interviewId` names the
// interview for its cells.
export async function getCellChange(
  supabase: SupabaseClient,
  leadId: string,
  interviewId: string | null,
  field: LeadCellField,
): Promise<Result<CellChange | null, CellChangeError> | NoAccess> {
  const { data, error } = await supabase.rpc("lead_cell_change", { lead_id: leadId, interview_id: interviewId, field })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "invalid") return { ok: false, error: "invalid" }
    console.error("Could not read who changed a cell", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: true, data: null }
  const row = data as { changed_at: string; actor_kind: string; staff_name: string | null; value: unknown }
  return { ok: true, data: { changedAt: row.changed_at, actorKind: row.actor_kind, staffName: row.staff_name, value: row.value } }
}
