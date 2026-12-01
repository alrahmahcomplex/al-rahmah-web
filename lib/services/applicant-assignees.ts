import type { SupabaseClient } from "@supabase/supabase-js"

import type { Result } from "./result"

// Who an applicant is assigned to (prototype D7FoCbSoow7QWMMDAf1MVf v5). An
// applicant has no assignee until someone holding leads.assign picks one of
// the staff their own role manages (Staff and roles); a class change never
// moves it. The database checks every rule; this file turns its answers into
// a Result.

export type StaffName = { id: string; name: string }

export type AssignError = "forbidden" | "not-found" | "closed" | "not-assignable" | "unavailable"

const REFUSALS: Record<string, AssignError> = {
  not_permitted: "forbidden",
  not_found: "not-found",
  lead_closed: "closed",
  not_assignable: "not-assignable",
}

/**
 * Assigns `staffId` to the applicant, or removes its assignee when null.
 * Assigning the person already assigned changes nothing (`changed: false`).
 */
export async function assignApplicant(
  supabase: SupabaseClient,
  leadId: string,
  staffId: string | null,
): Promise<Result<{ changed: boolean }, AssignError>> {
  const { data, error } = await supabase.rpc("assign_applicant", { lead_id: leadId, staff_id: staffId })
  if (error) {
    // 42501: not granted at all, as for someone signed out. 22P02: an id that isn't one.
    if (error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.code === "22P02") return { ok: false, error: "not-found" }
    const refusal = REFUSALS[error.message]
    if (refusal) return { ok: false, error: refusal }
    console.error("Could not assign an applicant", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: { changed: (data as { changed: boolean }).changed } }
}

/** The staff the signed-in person may assign, by name. Empty without leads.assign. */
export async function listAssignableStaff(supabase: SupabaseClient): Promise<Result<StaffName[], "unavailable">> {
  const { data, error } = await supabase.rpc("assignable_staff")
  if (error?.code === "42501") return { ok: true, data: [] }
  if (error) {
    console.error("Could not list the staff who may be assigned", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: ((data ?? []) as { id: string; full_name: string }[]).map((row) => ({ id: row.id, name: row.full_name })) }
}

/** Each assigned applicant of an enrollment year: its assignee by lead id. */
export async function listYearAssignees(
  supabase: SupabaseClient,
  enrollmentYear: number,
): Promise<Result<Map<string, StaffName>, "unavailable">> {
  const { data, error } = await supabase.rpc("assignee_names", { enrollment_year: enrollmentYear })
  if (error?.code === "42501") return { ok: true, data: new Map() }
  if (error) {
    console.error("Could not read the applicants' assignees", error)
    return { ok: false, error: "unavailable" }
  }
  const rows = (data ?? []) as { lead_id: string; staff_id: string; full_name: string | null }[]
  return { ok: true, data: new Map(rows.map((row) => [row.lead_id, { id: row.staff_id, name: row.full_name ?? "" }])) }
}

/** One applicant's assignee; null when it has none. */
export async function getApplicantAssignee(supabase: SupabaseClient, leadId: string): Promise<Result<StaffName | null, "unavailable">> {
  const { data, error } = await supabase.from("applicant_assignees").select("staff_id").eq("lead_id", leadId).maybeSingle<{ staff_id: string }>()
  if (error && error.code !== "22P02") {
    console.error("Could not read an applicant's assignee", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: true, data: null }
  const named = await supabase.rpc("assignee_name", { staff_id: data.staff_id })
  if (named.error) {
    console.error("Could not read an assignee's name", named.error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: { id: data.staff_id, name: (named.data as string | null) ?? "" } }
}
