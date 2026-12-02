import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// Current students (#581): students already at the school, on file as leads
// marked `current_student` so they hold a seat in the next year with no
// payment (ADR 0009). The database checks every rule and the permission
// `current_students.manage` itself
// (supabase/migrations/20270212100100_current_students.sql); these calls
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
export async function removeCurrentStudent(supabase: SupabaseClient, leadId: string): Promise<Result<null, CurrentStudentError> | NoAccess> {
  const { error } = await supabase.rpc("remove_current_student", { lead_id: leadId })
  const denied = noAccess(error)
  if (denied) return denied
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
): Promise<Result<null, CurrentStudentError> | NoAccess> {
  const { error } = await supabase.rpc("move_current_student", { lead_id: leadId, class_name: className })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: currentStudentError(error, "move a current student") }
  return { ok: true, data: null }
}

export type MovedUpFrom = { className: LeadClass; label: string | null }

/** The class and stream a current student moved up from; null for any other lead. Needs leads.view (row-level security). */
export async function getMovedUpFrom(supabase: SupabaseClient, leadId: string): Promise<Result<MovedUpFrom | null, "unavailable">> {
  const { data, error } = await supabase
    .from("leads")
    .select("moved_up_from_class, moved_up_from_label")
    .eq("id", leadId)
    .maybeSingle<{ moved_up_from_class: LeadClass | null; moved_up_from_label: string | null }>()
  if (error) {
    console.error("Could not read where a current student moved up from", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data?.moved_up_from_class) return { ok: true, data: null }
  return { ok: true, data: { className: data.moved_up_from_class, label: data.moved_up_from_label } }
}

export type AddParentError =
  | { kind: "forbidden" }
  | { kind: "not_found" }
  | { kind: "closed" }
  // A parent is on file already: change that one instead.
  | { kind: "has_parent" }
  | { kind: "invalid"; field: "full_name" | "phone" | null }
  | { kind: "unavailable" }

/**
 * Gives a current student whose file named no parent a new parent or
 * guardian, with no relationship yet. A number a Family on file already
 * holds leaves the new parent waiting on that Family, for staff to confirm
 * or reject on the record. Needs leads.edit.
 */
export async function addCurrentStudentParent(
  supabase: SupabaseClient,
  leadId: string,
  parent: { fullName: string; phone: string },
): Promise<Result<{ familyMatch: boolean }, AddParentError> | NoAccess> {
  const { data, error } = await supabase.rpc("add_current_student_parent", {
    lead_id: leadId,
    full_name: parent.fullName,
    phone: parent.phone,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: { kind: "forbidden" } }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: { kind: "not_found" } }
    if (error.message === "lead_closed") return { ok: false, error: { kind: "closed" } }
    if (error.message === "has_parent") return { ok: false, error: { kind: "has_parent" } }
    if (error.message === "invalid") {
      let field: unknown = null
      try {
        field = error.details ? (JSON.parse(error.details) as { field?: unknown }).field : null
      } catch {
        field = null
      }
      return { ok: false, error: { kind: "invalid", field: field === "full_name" || field === "phone" ? field : null } }
    }
    console.error("Could not add a parent to a current student", error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  return { ok: true, data: { familyMatch: (data as { family_match?: boolean } | null)?.family_match === true } }
}
