import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { EXPORT_COLUMNS, type ExportColumn } from "@/lib/export-columns"
import { toCsv } from "@/lib/import"
import { tanzaniaToday } from "@/lib/school-calendar"

import type { ClosureFilter, LeadClass, LeadStatus } from "./leads"
import type { Result } from "./result"

export { EXPORT_COLUMNS, type ExportColumn }

// Exporting students as a CSV. export_leads in the database decides who may
// have which columns, applies the Leads screen's filters, caps the rows and
// records the export in export_log (audited, so the Super Admin sees it in
// Audit), all in one call. This module names the columns, turns
// the rows into a CSV, and maps refusals.
//
// Tiers: `view` needs leads.view; `contact` needs leads.export; `full` is the
// Super Admin's only, decided by is_super_admin() in the database.

const COLUMN_BY_KEY = new Map<string, (typeof EXPORT_COLUMNS)[number]>(EXPORT_COLUMNS.map((column) => [column.key, column]))

export function isExportColumn(key: string): key is ExportColumn {
  return COLUMN_BY_KEY.has(key)
}

// The database's cap on one export.
export const EXPORT_ROW_CAP = 5000

// Which students: a year, a class, one import's leads, or the Applicants
// list as filtered now (leadIds: exactly those, in that order, and nothing else).
export type ExportFilters = {
  leadIds?: readonly string[]
  query?: string
  status?: LeadStatus
  closure?: ClosureFilter
  earlierLinkYear?: number
  className?: LeadClass
  enrollmentYear?: number
  importBatchId?: string
}

function filtersToDb(filters: ExportFilters) {
  // The list as filtered now goes alone: the database refuses it with any other filter.
  if (filters.leadIds) return { lead_ids: [...filters.leadIds] }
  const out: Record<string, string | number> = {}
  if (filters.query?.trim()) out.query = filters.query.trim()
  if (filters.status) out.status = filters.status
  if (filters.closure) out.closure = filters.closure
  if (filters.earlierLinkYear !== undefined) out.earlier_link_year = filters.earlierLinkYear
  if (filters.className) out.class_name = filters.className
  if (filters.enrollmentYear !== undefined) out.enrollment_year = filters.enrollmentYear
  if (filters.importBatchId) out.import_batch_id = filters.importBatchId
  return out
}

export type StudentExport = {
  columns: ExportColumn[]
  // One array of cells per student, in the screen's order and the columns'
  // order, every value already text.
  rows: string[][]
  rowCount: number
}

export type StudentExportError =
  | { kind: "forbidden" }
  // An unknown or repeated column, or a filter the database can't read.
  | { kind: "invalid" }
  // More than EXPORT_ROW_CAP students match.
  | { kind: "too-many"; rowCount: number | null }
  | { kind: "unavailable" }

// A value as the CSV writes it: yes or no, a date as yyyy-mm-dd at the
// school, numbers and text as they are, nothing for null.
export function cellText(column: ExportColumn, value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (column === "status_since" && typeof value === "string") {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : tanzaniaToday(date)
  }
  return String(value)
}

// Exports the students the filters find, with the columns asked. Records the
// export. Refused when any column's tier isn't held.
export async function exportStudents(
  supabase: SupabaseClient,
  filters: ExportFilters,
  columns: readonly ExportColumn[],
): Promise<Result<StudentExport, StudentExportError>> {
  if (columns.length === 0 || columns.some((column) => !isExportColumn(column)) || new Set(columns).size !== columns.length) {
    return { ok: false, error: { kind: "invalid" } }
  }
  const { data, error } = await supabase.rpc("export_leads", { filters: filtersToDb(filters), columns })
  if (error) {
    // 42501: the function isn't granted to the caller at all, as for someone signed out.
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: { kind: "forbidden" } }
    if (error.message === "invalid") return { ok: false, error: { kind: "invalid" } }
    if (error.message === "too_many") {
      let rowCount: number | null = null
      try {
        rowCount = (JSON.parse(error.details ?? "") as { row_count?: number }).row_count ?? null
      } catch {
        rowCount = null
      }
      return { ok: false, error: { kind: "too-many", rowCount } }
    }
    console.error("Could not export students", error)
    return { ok: false, error: { kind: "unavailable" } }
  }
  const answer = data as { rows: Record<string, unknown>[]; row_count: number }
  return {
    ok: true,
    data: {
      columns: [...columns],
      rows: answer.rows.map((row) => columns.map((column) => cellText(column, row[column]))),
      rowCount: answer.row_count,
    },
  }
}

// The CSV file's text: the headers, then each student. Cells that start like
// a formula are guarded, as every import and export file is.
export function studentsCsv(result: Pick<StudentExport, "columns" | "rows">): string {
  return toCsv([result.columns.map((column) => COLUMN_BY_KEY.get(column)!.header), ...result.rows])
}

// students-full-<yyyy-mm-dd>.csv, dated at the school.
export function exportFileName(now: Date = new Date()): string {
  return `students-full-${tanzaniaToday(now)}.csv`
}
