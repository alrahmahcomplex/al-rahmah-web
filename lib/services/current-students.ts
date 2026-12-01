import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import type { Result } from "./result"

// Current students (#581): students already at the school, on file as leads
// marked `current_student` so they hold a seat in the next year with no
// payment (ADR 0009). The database checks every rule and the permission
// `current_students.manage` itself
// (supabase/migrations/20270211100100_current_students.sql); these calls
// translate what it answers.

export type CurrentStudentError =
  | "forbidden"
  // No such lead, or the lead is not a current student.
  | "not_found"
  // Already removed (Declined): undone only through a reopening request.
  | "closed"
  // A school-fee payment counts for the student. A refund is not built yet.
  | "has_payments"
  // The student is in that class already.
  | "no_change"
  | "invalid"
  | "unavailable"

type RpcError = { message: string; code?: string }

function currentStudentError(error: RpcError, doing: string): CurrentStudentError {
  if (error.message === "not_permitted" || error.code === "42501") return "forbidden"
  // A malformed id is a missing lead, not an outage.
  if (error.message === "not_found" || error.code === "22P02") return "not_found"
  if (error.message === "lead_closed") return "closed"
  if (error.message === "has_payments" || error.message === "no_change" || error.message === "invalid") return error.message
  console.error(`Could not ${doing}`, error)
  return "unavailable"
}

/**
 * The student left the school: Declined with "Left the school", and their
 * seat goes to the first child waiting. Refused with `has_payments` once a
 * school-fee payment counts for them. Needs current_students.manage.
 */
export async function removeCurrentStudent(supabase: SupabaseClient, leadId: string): Promise<Result<null, CurrentStudentError>> {
  const { error } = await supabase.rpc("remove_current_student", { lead_id: leadId })
  if (error) return { ok: false, error: currentStudentError(error, "remove a current student") }
  return { ok: true, data: null }
}

/**
 * The student repeats a class or skips one: their fee follows the new class,
 * their old seat is freed, and the new class places them or has them wait.
 * Needs current_students.manage.
 */
export async function moveCurrentStudent(
  supabase: SupabaseClient,
  leadId: string,
  className: LeadClass,
): Promise<Result<null, CurrentStudentError>> {
  const { error } = await supabase.rpc("move_current_student", { lead_id: leadId, class_name: className })
  if (error) return { ok: false, error: currentStudentError(error, "move a current student") }
  return { ok: true, data: null }
}
