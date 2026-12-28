import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { TableOutput, TableScope } from "@/lib/table-file"

import type { Result } from "./result"

// The record of a standard table's Export or Print (#811). The page reads the
// rows itself, under the caller's own row-level security; record_table_export
// writes who took them out, which columns and how many rows, in export_log
// (audited, so the Super Admin sees it in Audit).

export type TableExportRecord = {
  /** The tables record_table_export knows. */
  kind: "interviews" | "promo_codes" | "agents" | "enrollments" | "applicants"
  columns: readonly string[]
  rowCount: number
  output: TableOutput | "print"
  /** Null on a page without an enrollment year. */
  enrollmentYear: number | null
  scope: TableScope
}

export type TableExportError = "forbidden" | "invalid" | "unavailable"

export async function recordTableExport(supabase: SupabaseClient, record: TableExportRecord): Promise<Result<null, TableExportError>> {
  const { error } = await supabase.rpc("record_table_export", {
    kind: record.kind,
    columns: record.columns,
    row_count: record.rowCount,
    output: record.output,
    filters: { ...(record.enrollmentYear !== null && { enrollment_year: record.enrollmentYear }), scope: record.scope },
  })
  if (!error) return { ok: true, data: null }
  // 42501: the function isn't granted to the caller at all, as for someone signed out.
  if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
  if (error.message === "invalid") return { ok: false, error: "invalid" }
  console.error("Could not record a table export", error)
  return { ok: false, error: "unavailable" }
}
