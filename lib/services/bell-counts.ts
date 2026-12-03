import type { SupabaseClient } from "@supabase/supabase-js"

import type { Result } from "./result"

// What the staff bell counts (app/staff/nav-counts.ts), in one call
// (staff_bell_counts). Each number is null for a caller who may not decide
// those requests: discount requests, Sibling ones included, need
// discounts.approve; reopening requests need reopenings.approve and
// leads.view. Access requests are those waiting for the caller to answer
// (lib/services/access-requests.ts).
export type BellCounts = {
  discountRequests: number | null
  reopeningRequests: number | null
  accessRequests: number
}

export async function getBellCounts(supabase: SupabaseClient): Promise<Result<BellCounts, "unavailable">> {
  const { data, error } = await supabase.rpc("staff_bell_counts").maybeSingle<{
    pending_discounts: number | null
    pending_reopenings: number | null
    pending_access_requests: number | null
  }>()
  if (error || !data) {
    console.error("Could not count the bell's requests", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: {
      discountRequests: data.pending_discounts === null ? null : Number(data.pending_discounts),
      reopeningRequests: data.pending_reopenings === null ? null : Number(data.pending_reopenings),
      accessRequests: Number(data.pending_access_requests ?? 0),
    },
  }
}
