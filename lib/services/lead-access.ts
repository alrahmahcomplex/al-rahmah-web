import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"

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
