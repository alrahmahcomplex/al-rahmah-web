import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// Who an applicant is assigned to (prototype D7FoCbSoow7QWMMDAf1MVf v5). An
// applicant has no assignee until someone holding leads.assign picks one of
// the staff their own role manages (Staff and roles); a class change never
// moves it. The database checks every rule; this file turns its answers into
// a Result.

export type StaffName = { id: string; name: string }

// Someone who may be assigned, with the classes, of those the signed-in
// person sees, that their role sees too (school split, ADR 0011): only they
// may be assigned an applicant in one of those classes.
export type AssignableStaff = StaffName & { classes: LeadClass[] }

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
): Promise<Result<{ changed: boolean }, AssignError> | NoAccess> {
  const { data, error } = await supabase.rpc("assign_applicant", { lead_id: leadId, staff_id: staffId })
  const denied = noAccess(error)
  if (denied) return denied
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

/** The staff the signed-in person may assign, by name, with the classes they see. Empty without leads.assign. */
export async function listAssignableStaff(supabase: SupabaseClient): Promise<Result<AssignableStaff[], "unavailable">> {
  const { data, error } = await supabase.rpc("assignable_staff")
  if (error?.code === "42501") return { ok: true, data: [] }
  if (error) {
    console.error("Could not list the staff who may be assigned", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as { id: string; full_name: string; classes: LeadClass[] }[]).map((row) => ({
      id: row.id,
      name: row.full_name,
      classes: row.classes,
    })),
  }
}

type AssigneeRow = { lead_id: string; staff_id: string; full_name: string | null }

// The API hands back at most 1,000 rows a request (supabase/config.toml, max_rows).
const ASSIGNEE_CHUNK = 1000

/** Each assigned applicant of an enrollment year: its assignee by lead id. A smaller `chunk` is for tests. */
export async function listYearAssignees(
  supabase: SupabaseClient,
  enrollmentYear: number,
  { chunk = ASSIGNEE_CHUNK }: { chunk?: number } = {},
): Promise<Result<Map<string, StaffName>, "unavailable">> {
  const found = new Map<string, StaffName>()
  for (let from = 0; ; from += chunk) {
    const { data, error } = await supabase
      .rpc("assignee_names", { enrollment_year: enrollmentYear })
      .order("lead_id")
      .range(from, from + chunk - 1)
    if (error?.code === "42501") return { ok: true, data: new Map() }
    if (error) {
      console.error("Could not read the applicants' assignees", error)
      return { ok: false, error: "unavailable" }
    }
    const rows = (data ?? []) as unknown as AssigneeRow[]
    for (const row of rows) found.set(row.lead_id, { id: row.staff_id, name: row.full_name ?? "" })
    if (rows.length < chunk) break
  }
  return { ok: true, data: found }
}

/** The assignees of these applicants, whatever their year: its assignee by lead id. */
export async function listAssigneesOf(supabase: SupabaseClient, leadIds: readonly string[]): Promise<Result<Map<string, StaffName>, "unavailable">> {
  const found = new Map<string, string>()
  for (let at = 0; at < leadIds.length; at += 200) {
    const { data, error } = await supabase
      .from("applicant_assignees")
      .select("lead_id, staff_id")
      .in("lead_id", leadIds.slice(at, at + 200))
      .overrideTypes<{ lead_id: string; staff_id: string }[], { merge: false }>()
    if (error) {
      console.error("Could not read the applicants' assignees", error)
      return { ok: false, error: "unavailable" }
    }
    for (const row of data ?? []) found.set(row.lead_id, row.staff_id)
  }
  const names = await listAssigneeNames(supabase, found.values())
  if (!names.ok) return names
  return { ok: true, data: new Map([...found].map(([leadId, staffId]) => [leadId, { id: staffId, name: names.data.get(staffId) ?? "" }])) }
}

/**
 * The names of these staff, by id. Staff rows are for administrators only, so each comes through assignee_name, which
 * leaves out someone assigned to no one.
 */
export async function listAssigneeNames(supabase: SupabaseClient, staffIds: Iterable<string>): Promise<Result<Map<string, string>, "unavailable">> {
  const ids = [...new Set(staffIds)]
  const answers = await Promise.all(ids.map((staffId) => supabase.rpc("assignee_name", { staff_id: staffId })))
  const failed = answers.find((answer) => answer.error)
  if (failed) {
    console.error("Could not read an assignee's name", failed.error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: new Map(ids.flatMap((id, at) => (typeof answers[at].data === "string" ? [[id, answers[at].data]] : []))) }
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
