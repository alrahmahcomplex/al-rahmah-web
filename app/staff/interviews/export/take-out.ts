import "server-only"

import { listYearInterviews } from "@/lib/services/interview-list"
import type { Result } from "@/lib/services/result"
import { listYearReleaseStatus } from "@/lib/services/result-release"
import type { StaffMember } from "@/lib/services/staff-auth"
import { recordTableExport } from "@/lib/services/table-export"
import { TABLE_OUTPUTS, TABLE_SCOPES, type TableOutput, type TableScope } from "@/lib/table-file"
import { createClient } from "@/utils/supabase/server"

import { opensStudentPage } from "../../no-access/needs"
import { INTERVIEW_COLUMNS, parseBoard, parseYear, type BoardRow, type ColumnKey } from "../board"
import { boardRows } from "../rows"
import { scopeRows, type TableOut } from "../table-out"

// Export and Print of the Interviews table (#811): what was asked is read
// back here, the year's rows are read again under the person's own row-level
// security, and the record is written before anything leaves. No record, no
// file. The rows hold the saved values: changes not saved yet are not in them.

/** What the sheet sends: the list's own address for its search, filters and sort. */
export type TakeOutAsk = { year: string; scope: string; list: string; columns: readonly string[] }

/** The ask read back, or null when any of it can't be: a file always holds what was asked. */
export function readAsk({ year: asked, scope, list, columns }: TakeOutAsk): TableOut | null {
  const year = parseYear(asked)
  if (year === undefined || !(TABLE_SCOPES as readonly string[]).includes(scope) || list.length > 20_000) return null
  const all = INTERVIEW_COLUMNS.map((column) => column.key)
  if (columns.length === 0 || new Set(columns).size !== columns.length || !columns.every((key) => (all as string[]).includes(key))) return null
  return {
    scope: scope as TableScope,
    year,
    state: parseBoard(new URLSearchParams(list)),
    // The full table is every column in its usual order, whatever is on screen.
    columns: scope === "full" ? all : (columns as ColumnKey[]),
  }
}

export const isOutput = (value: string): value is TableOutput => (TABLE_OUTPUTS as readonly string[]).includes(value)

export const REFUSED = {
  invalid: { status: 400, text: "This could not be read. Reload the page and try again." },
  forbidden: { status: 403, text: "Your role can’t see interviews." },
  unavailable: { status: 503, text: "The interviews could not be read. Try again in a moment." },
} as const

/** The year's rows, once the export or print is recorded. */
export async function takeOut(staff: StaffMember, out: TableOut, output: TableOutput | "print"): Promise<Result<{ rows: BoardRow[]; count: number }, keyof typeof REFUSED>> {
  if (!opensStudentPage(staff)) return { ok: false, error: "forbidden" }
  const supabase = await createClient()
  const [list, statuses] = await Promise.all([listYearInterviews(supabase, out.year), listYearReleaseStatus(supabase, out.year)])
  if (!list.ok || !statuses.ok) return { ok: false, error: "unavailable" }
  const rows = boardRows(list.data, statuses.data)
  const count = scopeRows(out.scope, rows, out.state).length
  const recorded = await recordTableExport(supabase, { kind: "interviews", columns: out.columns, rowCount: count, output, enrollmentYear: out.year, scope: out.scope })
  return recorded.ok ? { ok: true, data: { rows, count } } : { ok: false, error: recorded.error }
}
