import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { parseYear } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { tanzaniaToday } from "@/lib/school-calendar"
import type { Result } from "@/lib/services/result"
import { getStaffUser, type StaffMember } from "@/lib/services/staff-auth"
import { recordTableExport, type TableExportRecord } from "@/lib/services/table-export"
import { TABLE_OUTPUTS, TABLE_SCOPES, type PrintedTable, type TableOutput, type TableScope } from "@/lib/table-file"
import { scopeRows, tablePaper, tableSheet, takenColumns, type TableOut } from "@/lib/table-out"
import { parseTableState, seenBy, type ListState, type TablePage } from "@/lib/table-page"
import { tablePdf } from "@/lib/table-pdf"
import { sheetCsv, sheetXlsx } from "@/lib/table-sheet"
import { createClient } from "@/utils/supabase/server"

import { schoolsSeen } from "../no-access/needs"
import { requireStaff } from "../session"

// Export and Print of a standard table, for any staff page (#811, #815). What
// was asked is read back here against the columns the person may see, a
// column they may not take out is left out, the rows are read again under the
// person's own row-level security, and the record is written before anything
// leaves. No record, no file. The rows hold the saved values: changes not
// saved yet are not in them.
//
// A page gives its `TableSource`, then has a route whose POST is
// `exportTable(source, request)` at `<its address>/export`, and a Server
// Action that answers `printTable(source, ask)`.

export type TableSource<Row> = {
  table: TablePage<Row>
  /** The table's name in the Activity log's record; the database keeps the list of them and of their columns. */
  kind: TableExportRecord["kind"]
  /** Whether the person may open the page. */
  opens: (staff: StaffMember) => boolean
  /** Every row of the list, read on the person's own session. Call it through `readSeenRows`, never by itself. */
  readRows: (supabase: SupabaseClient, ask: RowsAsk) => Promise<Result<Row[], "unavailable">>
}

/** What a page may need to read its rows. */
export type RowsAsk = {
  /** null on a page without one. */
  year: number | null
  /** The person reading, for words in a row that depend on their permissions. */
  staff: StaffMember
  /**
   * The list as its address has it, for a list only a link opens whose rows must be marked first. It comes from the
   * browser. Don't narrow the rows by it: they are narrowed afterwards, and only for Current view.
   */
  state: ListState
}

/**
 * The rows as the person may see them: a value whose column's `needsToSee` they lack is gone. A page with such a column
 * reads its own rows with this too, before any of them go to the browser.
 */
export async function readSeenRows<Row>({ table, readRows }: Pick<TableSource<Row>, "table" | "readRows">, supabase: SupabaseClient, ask: RowsAsk): Promise<Result<readonly Row[], "unavailable">> {
  const read = await readRows(supabase, ask)
  return read.ok ? { ok: true, data: seenBy(table, ask.staff.permissions).rows(read.data) } : read
}

/** What the sheet sends: the list's own address for its search, filters and sort. `year` is "" on a page without one. */
export type TakeOutAsk = { year: string; scope: string; list: string; columns: readonly string[] }

type Refusal = "invalid" | "forbidden" | "unavailable"
const STATUS: Record<Refusal, number> = { invalid: 400, forbidden: 403, unavailable: 503 }

/** What a refusal says, in the sheet that asked. */
export const refusalText = ({ nouns }: Pick<TablePage<never>, "nouns">, why: Refusal): string =>
  ({
    invalid: "This could not be read. Reload the page and try again.",
    forbidden: `Your role can’t see ${nouns[1]}.`,
    unavailable: `The ${nouns[1]} could not be read. Try again in a moment.`,
  })[why]

/**
 * The ask read back, or null when any of it can't be: a file always holds what was asked, but for the columns the
 * person may not take out. Those are left out here, whatever the browser sent. A column they may not even see is read
 * like one that doesn't exist: asked for, the ask is refused; in the address, its filter and sort mean nothing.
 */
export function readAsk<Row, Key extends string>(page: TablePage<Row, Key>, { year: asked, scope, list, columns }: TakeOutAsk, permissions: readonly Permission[]): TableOut<Key> | null {
  const { table } = seenBy(page, permissions)
  const year = table.yearly ? parseYear(asked) : null
  if (year === undefined || !(TABLE_SCOPES as readonly string[]).includes(scope) || list.length > 20_000) return null
  const all: readonly string[] = table.columns.map((column) => column.key)
  if (columns.length === 0 || new Set(columns).size !== columns.length || !columns.every((key) => all.includes(key))) return null
  const taken = takenColumns(table, permissions)
  // The full table is every column in its usual order, whatever is on screen.
  const out = scope === "full" ? taken : (columns as readonly Key[]).filter((key) => taken.includes(key))
  if (out.length === 0) return null
  return { scope: scope as TableScope, year, state: parseTableState(table, new URLSearchParams(list)), columns: out }
}

/** The list's rows, once the export or print is recorded. */
export async function takeOut<Row>(
  source: TableSource<Row>,
  staff: StaffMember,
  out: TableOut,
  output: TableOutput | "print",
): Promise<Result<{ rows: readonly Row[]; count: number }, Refusal>> {
  const { table, kind, opens } = source
  if (!opens(staff)) return { ok: false, error: "forbidden" }
  const supabase = await createClient()
  const read = await readSeenRows(source, supabase, { year: out.year, staff, state: out.state })
  if (!read.ok) return read
  const rows = read.data
  const count = scopeRows(table, out.scope, rows, out.state).length
  const recorded = await recordTableExport(supabase, { kind, columns: out.columns, rowCount: count, output, enrollmentYear: out.year, scope: out.scope })
  return recorded.ok ? { ok: true, data: { rows, count } } : { ok: false, error: recorded.error }
}

const TYPES: Record<TableOutput, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
}

const isOutput = (value: string): value is TableOutput => (TABLE_OUTPUTS as readonly string[]).includes(value)

/** The download the Export sheet posts for: an Excel workbook, a CSV or a PDF, never cached. A refusal is a short line of plain text with its status, shown in the sheet. */
export async function exportTable<Row>(source: TableSource<Row>, request: Request): Promise<Response> {
  const { table } = source
  const refuse = (why: Refusal) => new Response(refusalText(table, why), { status: STATUS[why], headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })
  const staff = await requireStaff()
  const asked = new URLSearchParams(await request.text())
  const output = asked.get("output") ?? ""
  const out = readAsk(table, { year: asked.get("year") ?? "", scope: asked.get("scope") ?? "", list: asked.get("list") ?? "", columns: asked.getAll("col") }, staff.permissions)
  if (!out || !isOutput(output)) return refuse("invalid")

  const taken = await takeOut(source, staff, out, output)
  if (!taken.ok) return refuse(taken.error)
  const { rows, count } = taken.data
  const file =
    output === "pdf"
      ? await tablePdf(tablePaper(table, out, { rows, sees: schoolsSeen(staff), by: staff.name, verb: "Exported", today: tanzaniaToday() }))
      : output === "xlsx"
        ? await sheetXlsx(tableSheet(table, out, rows))
        : sheetCsv(tableSheet(table, out, rows))
  return new Response(file, {
    headers: {
      "Content-Type": TYPES[output],
      "Content-Disposition": `attachment; filename="${table.key}${out.year === null ? "" : `-${out.year}`}.${output}"`,
      "Cache-Control": "no-store",
      "X-Row-Count": String(count),
    },
  })
}

export const SIGNED_OUT = "Your sign-in ran out. Sign in again, then try again."

export type PrintAnswer = { ok: true; table: PrintedTable; count: number } | { ok: false; message: string }

/** The pages' words for the Print sheet, recorded as an export is. `ask` comes straight from a Server Action, so its shape is checked too. */
export async function printTable<Row>(source: TableSource<Row>, ask: TakeOutAsk): Promise<PrintAnswer> {
  const { table } = source
  const staff = await getStaffUser(await createClient())
  if (!staff.ok) return { ok: false, message: SIGNED_OUT }
  const shaped = typeof ask === "object" && ask !== null && [ask.year, ask.scope, ask.list].every((each) => typeof each === "string") && Array.isArray(ask.columns)
  const out = shaped ? readAsk(table, ask, staff.data.permissions) : null
  if (!out) return { ok: false, message: refusalText(table, "invalid") }
  const taken = await takeOut(source, staff.data, out, "print")
  if (!taken.ok) return { ok: false, message: refusalText(table, taken.error) }
  const paper = tablePaper(table, out, { rows: taken.data.rows, sees: schoolsSeen(staff.data), by: staff.data.name, verb: "Printed", today: tanzaniaToday() })
  return { ok: true, table: paper, count: taken.data.count }
}
