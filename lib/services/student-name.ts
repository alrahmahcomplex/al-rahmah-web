import type { SupabaseClient } from "@supabase/supabase-js"

import type { LastNameFrom, StudentNameParts } from "@/lib/names"

import { invalidFieldOf, type CorrectionError, type LeadClosure, type LeadStatus } from "./leads"
import { noAccess, type NoAccess } from "./no-access"
import type { Result } from "./result"

// The student's name and the father's name in one save (#797), through
// save_student_name. When the father's name changes and brothers or sisters
// hold the same father's name, the first call is refused as `father-choice`,
// naming the ones the caller sees, and nothing is saved. The second call
// carries where the new name goes:
//   `all`: on every sibling too (refused whole as `sibling-not-seen` when one
//          is in a school the caller can't see);
//   `own`: on this student only, who leaves the sibling count until a
//          Sibling request is granted;
//   `request`: `own`, and a Sibling request with the note "Same mother."
// Needs leads.edit. Every rule lives in the database.

export type FatherChoice = "all" | "own" | "request"

export const FATHER_CHOICES: readonly FatherChoice[] = ["all", "own", "request"]

// `fatherBefore`: the father's name the screen showed. When the record no
// longer holds it, the save is refused as `father-changed`.
export type StudentNameChanges = { fatherBefore?: string | null } & (
  | { nameParts: StudentNameParts & { lastNameFrom?: LastNameFrom } }
  | { fullName?: string; fatherFullName?: string }
)

export type NameSibling = { leadId: string; studentName: string; fatherFullName: string }

export type StudentNameSaved = {
  assigneeCleared: string | null
  // How many siblings took the new name (`all`).
  siblingsWritten: number
  // The siblings the caller sees, whose records may have moved.
  siblingIds: string[]
  // The student counted in the sibling group before and not now.
  leftGroup: boolean
  // The Sibling request of `request`: sent now, or one already open kept.
  request: "sent" | "already_pending" | null
}

export type StudentNameError =
  | CorrectionError
  | { kind: "father-choice"; fatherFullName: string; siblings: NameSibling[] }
  // The siblings changed since the step was shown.
  | { kind: "siblings-changed" }
  // The father's name changed since the screen showed it.
  | { kind: "father-changed" }
  | { kind: "sibling-not-seen" }
  // The Sibling request of `request` was refused, so nothing was saved.
  | { kind: "request-refused" }

type Row =
  | { result: "updated"; assignee_cleared: string | null; siblings_written: number; sibling_ids?: unknown[]; left_group: boolean; request: "sent" | "already_pending" | null }
  | { result: "duplicate"; lead_id: string; admission_number: string; status: LeadStatus; closure: LeadClosure | null }

function detailOf(details: string | null | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = details ? JSON.parse(details) : {}
    return parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function choiceOf(details: string | null | undefined): StudentNameError | null {
  const detail = detailOf(details)
  if (typeof detail.father_full_name !== "string" || !Array.isArray(detail.siblings)) return null
  const siblings: NameSibling[] = []
  for (const s of detail.siblings as unknown[]) {
    const row = s as Record<string, unknown> | null
    if (!row || typeof row.lead_id !== "string" || typeof row.student_name !== "string" || typeof row.father_full_name !== "string") return null
    siblings.push({ leadId: row.lead_id, studentName: row.student_name, fatherFullName: row.father_full_name })
  }
  return siblings.length > 0 ? { kind: "father-choice", fatherFullName: detail.father_full_name, siblings } : null
}

const REQUEST_REFUSALS = ["already_counts", "request_reused", "request_missing", "busy"]

export async function saveStudentName(
  supabase: SupabaseClient,
  leadId: string,
  changes: StudentNameChanges,
  choice: { fatherChoice: FatherChoice; requestId: string } | null = null,
): Promise<Result<StudentNameSaved, StudentNameError> | NoAccess> {
  const parts = "nameParts" in changes ? changes.nameParts : null
  const plain = "nameParts" in changes ? null : changes
  // null is sent too: a record with no father's name yet that someone fills in meanwhile is refused.
  const before = changes.fatherBefore !== undefined ? { father_full_name_before: changes.fatherBefore } : {}
  const { data, error } = await supabase.rpc("save_student_name", {
    lead_id: leadId,
    changes: parts
      ? {
          ...before,
          first_name: parts.firstName,
          father_first: parts.fatherFirst,
          father_middle: parts.fatherMiddle,
          father_last: parts.fatherLast,
          ...(parts.lastNameFrom !== undefined ? { last_name_from: parts.lastNameFrom } : {}),
        }
      : {
          ...before,
          ...(plain?.fullName !== undefined ? { full_name: plain.fullName } : {}),
          ...(plain?.fatherFullName !== undefined ? { father_full_name: plain.fatherFullName } : {}),
        },
    father_choice: choice?.fatherChoice ?? null,
    request_id: choice?.requestId ?? null,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "father_name_choice") {
      const asked = choiceOf(error.details)
      if (asked) return { ok: false, error: asked }
    }
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: { kind: "forbidden" } }
    // 22P02: an id that isn't a uuid, so no lead has it.
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: { kind: "not-found" } }
    if (error.message === "lead_closed") return { ok: false, error: { kind: "closed" } }
    if (error.message === "father_changed") return { ok: false, error: { kind: "father-changed" } }
    if (error.message === "siblings_changed") return { ok: false, error: { kind: "siblings-changed" } }
    if (error.message === "sibling_not_seen") return { ok: false, error: { kind: "sibling-not-seen" } }
    if (REQUEST_REFUSALS.includes(error.message)) return { ok: false, error: { kind: "request-refused" } }
    if (error.message === "invalid") {
      // The Sibling request's own refusal names the sibling it would compare with.
      if (detailOf(error.details).field === "sibling_of") return { ok: false, error: { kind: "request-refused" } }
      return { ok: false, error: { kind: "invalid", field: invalidFieldOf(error.details) } }
    }
    console.error("Could not save a student's name", error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  const row = data as Row
  if (row.result === "duplicate") {
    return {
      ok: false,
      error: { kind: "duplicate", lead: { id: row.lead_id, admissionNumber: row.admission_number, status: row.status, closure: row.closure } },
    }
  }
  return {
    ok: true,
    data: {
      assigneeCleared: row.assignee_cleared ?? null,
      siblingsWritten: row.siblings_written ?? 0,
      siblingIds: Array.isArray(row.sibling_ids) ? row.sibling_ids.filter((id): id is string => typeof id === "string") : [],
      leftGroup: row.left_group === true,
      request: row.request ?? null,
    },
  }
}
