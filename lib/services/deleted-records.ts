import type { SupabaseClient } from "@supabase/supabase-js"

// A deleted record leaves one `record_deleted` audit line whose row_id is the
// record's id (#644, ADR 0012). History and Audit lookups that miss a
// student, agent or Promo code read its name from that line, so the entry
// shows "<NAME> · deleted" rather than a bare id (#648). Reading audit_log
// needs audit.view, as every screen that calls this already does.

export type DeletedRecord = {
  kind: string
  // The student's or agent's name, a Promo code's label, a year.
  name: string
  // An Admission Number, or an agent's or Promo code's code.
  number: string | null
}

const BATCH = 100

// The deleted records among `ids`. Missing on any failure: the screens then
// show the id, as for any name they can't read.
export async function readDeletedRecords(supabase: SupabaseClient, ids: readonly string[]): Promise<Record<string, DeletedRecord>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return {}
  const batches: string[][] = []
  for (let i = 0; i < unique.length; i += BATCH) batches.push(unique.slice(i, i + BATCH))
  const results = await Promise.all(
    batches.map((batch) =>
      supabase.from("audit_log").select("row_id, new_values").eq("action", "record_deleted").in("row_id", batch),
    ),
  )
  const out: Record<string, DeletedRecord> = {}
  for (const { data, error } of results) {
    if (error) {
      console.error("Could not read the names of deleted records", error)
      continue
    }
    for (const row of (data ?? []) as { row_id: string | null; new_values: Record<string, unknown> | null }[]) {
      const values = row.new_values ?? {}
      if (!row.row_id || typeof values.kind !== "string" || typeof values.name !== "string") continue
      out[row.row_id] = { kind: values.kind, name: values.name, number: typeof values.number === "string" ? values.number : null }
    }
  }
  return out
}
