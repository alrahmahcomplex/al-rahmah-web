import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import { noAccess, type NoAccess } from "./no-access"
import type { Result } from "./result"

// Whether the signed-in staff member may see a student (school split, part
// 6): a page that read nothing for an id asks this, so a student in a school
// they can't see shows No access, and only a missing one shows not found.
export async function getLeadAccess(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<null, "not-found" | "unavailable"> | NoAccess> {
  return answer(await supabase.rpc("lead_access", { lead_id: leadId }))
}

// The same for a re-application's student; a missing re-application is not-found.
export async function getReApplicationAccess(
  supabase: SupabaseClient,
  reApplicationId: string,
): Promise<Result<null, "not-found" | "unavailable"> | NoAccess> {
  return answer(await supabase.rpc("re_application_access", { re_application_id: reApplicationId }))
}

function answer({ error }: { error: PostgrestError | null }): Result<null, "not-found" | "unavailable"> | NoAccess {
  if (!error) return { ok: true, data: null }
  const hidden = noAccess(error)
  if (hidden) return hidden
  // A malformed id is a missing student, not an outage.
  if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
  console.error("Could not check access to a student", error)
  return { ok: false, error: "unavailable" }
}

// A brother or sister in a school the caller can't see: name and class only
// (school split, part 3a, ADR 0011). `unconfirmed` marks a child of a contact
// the Admission form matched to the custodian, not yet confirmed by staff:
// not on the custodian itself (#514).
export type HiddenChild = { leadId: string; studentName: string; className: LeadClass; unconfirmed: boolean }

/**
 * The children on a family's custodian (or matched to it) in a school the
 * caller can't see, for a caller who sees another child of the family;
 * empty for anyone else.
 */
export async function listHiddenChildren(supabase: SupabaseClient, contactId: string): Promise<Result<HiddenChild[], "unavailable">> {
  const { data, error } = await supabase.rpc("family_hidden_children", { family_contact_id: contactId })
  if (error) {
    console.error("Could not list a family's children in the other school", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as { lead_id: string; student_name: string; class_name: LeadClass; unconfirmed?: boolean }[]).map((row) => ({
      leadId: row.lead_id,
      studentName: row.student_name,
      className: row.class_name,
      // Missing before the 20270312100100 migration: counted as unconfirmed, so the Family page leaves the child out.
      unconfirmed: row.unconfirmed !== false,
    })),
  }
}
