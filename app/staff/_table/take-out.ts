import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { parseYear } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { tanzaniaToday } from "@/lib/school-calendar"
import type { Result } from "@/lib/services/result"
import { getStaffUser, type StaffMember } from "@/lib/services/staff-auth"
import { recordTableExport, type TableExportRecord } from "@/lib/services/table-export"
import { TABLE_OUTPUTS, TABLE_SCOPES, type PrintedTable, type TableOutput, type TableScope } from "@/lib/table-file"
import { fullTableColumns, scopeRows, tablePaper, tableSheet, takenColumns, type TableOut } from "@/lib/table-out"
import { parseTableState, seenTable, type FilterNames, type SeenRows, type TablePage, type TableState } from "@/lib/table-page"
import { tablePdf } from "@/lib/table-pdf"
import { sheetCsv, sheetXlsx } from "@/lib/table-sheet"
import { createClient } from "@/utils/supabase/server"

import { schoolsSeen } from "../no-access/needs"
import { requireStaff } from "../session"
import { readSeenRows, type RowsAsk } from "./seen-rows"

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
  /** Every row of the list, read on the person's own session. `readSeenRows` calls it, for Export and Print and for a page. */
  readRows: (supabase: SupabaseClient, ask: RowsAsk) => Promise<Result<Row[], "unavailable">>
  /** What the printed page calls the page's own filters that are on (`own`), when that is read from the database. */
  readNames?: (supabase: SupabaseClient, own: TableState["own"]) => Promise<FilterNames>
}

/**
 * The source of a page whose columns depend on the person or the year, such as
 * Enrollments (#826). `make` reads what they depend on, on the person's own
 * session, and answers the table and rows of that one request: what the
 * browser sent never decides which columns there are. Rows it has already read
 * needn't be read again.
 */
export type MadeTableSource<Row> = Omit<TableSource<Row>, "table" | "readRows"> & {
  /** What is known before the table is made. */
  names: Pick<TablePage<Row>, "nouns" | "yearly">
  make: (supabase: SupabaseClient, ask: Pick<RowsAsk, "year" | "staff">) => Promise<Result<Pick<TableSource<Row>, "table" | "readRows">, "unavailable">>
}

type AnySource<Row> = TableSource<Row> | MadeTableSource<Row>

const namesOf = <Row,>(source: AnySource<Row>) => ("make" in source ? source.names : source.table)

/** The source this request uses. A made one is made only for someone who may open the page. */
async function sourceFor<Row>(source: AnySource<Row>, staff: StaffMember, askedYear: string): Promise<Result<TableSource<Row>, Refusal>> {
  if (!("make" in source)) return { ok: true, data: source }
  if (!source.opens(staff)) return { ok: false, error: "forbidden" }
  const year = source.names.yearly ? parseYear(askedYear) : null
  if (year === undefined) return { ok: false, error: "invalid" }
  const made = await source.make(await createClient(), { year, staff })
  return made.ok ? { ok: true, data: { ...source, ...made.data } } : made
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
 * like one that doesn't exist: asked for, the ask is refused; in the address, its filter and sort mean nothing. So is
 * a column only Full table holds: that choice adds it, and nothing asks for it by name.
 */
export function readAsk<Row>(page: TablePage<Row>, { year: asked, scope, list, columns }: TakeOutAsk, permissions: readonly Permission[]): TableOut | null {
  const table = seenTable(page, permissions)
  const year = table.yearly ? parseYear(asked) : null
  if (year === undefined || !(TABLE_SCOPES as readonly string[]).includes(scope) || list.length > 20_000) return null
  const all: readonly string[] = table.columns.map((column) => column.key)
  if (columns.length === 0 || new Set(columns).size !== columns.length || !columns.every((key) => all.includes(key))) return null
  const taken = takenColumns(table, permissions)
  // The full table is every column in its usual order, whatever is on screen, and those only it holds.
  const out = scope === "full" ? fullTableColumns(table, permissions) : columns.filter((key) => taken.includes(key))
  if (out.length === 0) return null
  return { scope: scope as TableScope, year, state: parseTableState(table, new URLSearchParams(list)), columns: out }
}

/** The list's rows, once the export or print is recorded. */
export async function takeOut<Row>(
  source: TableSource<Row>,
  staff: StaffMember,
  out: TableOut,
  output: TableOutput | "print",
): Promise<Result<{ rows: SeenRows<Row>; count: number; names?: FilterNames }, Refusal>> {
  if (!source.opens(staff)) return { ok: false, error: "forbidden" }
  const table = seenTable(source.table, staff.permissions)
  const supabase = await createClient()
  // Only paper says what its rows are filtered by.
  const said = out.scope === "current_view" && (output === "pdf" || output === "print")
  const [read, names] = await Promise.all([readSeenRows(source, supabase, { year: out.year, staff, state: out.state, columns: out.columns, scope: out.scope }), said ? source.readNames?.(supabase, out.state.own) : undefined])
  if (!read.ok) return read
  const rows = read.data
  const count = scopeRows(table, out.scope, rows, out.state).length
  const recorded = await recordTableExport(supabase, { kind: source.kind, columns: out.columns, rowCount: count, output, enrollmentYear: out.year, scope: out.scope })
  return recorded.ok ? { ok: true, data: { rows, count, names } } : { ok: false, error: recorded.error }
}

const TYPES: Record<TableOutput, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
}

const isOutput = (value: string): value is TableOutput => (TABLE_OUTPUTS as readonly string[]).includes(value)

/** The download the Export sheet posts for: an Excel workbook, a CSV or a PDF, never cached. A refusal is a short line of plain text with its status, shown in the sheet. */
export async function exportTable<Row>(page: TableSource<Row> | MadeTableSource<Row>, request: Request): Promise<Response> {
  const staff = await requireStaff()
  const refuse = (why: Refusal) => new Response(refusalText(namesOf(page), why), { status: STATUS[why], headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })
  const asked = new URLSearchParams(await request.text())
  const output = asked.get("output") ?? ""
  const made = await sourceFor(page, staff, asked.get("year") ?? "")
  if (!made.ok) return refuse(made.error)
  const source = made.data
  // From here on, the table as this person sees it.
  const table = seenTable(source.table, staff.permissions)
  const out = readAsk(table, { year: asked.get("year") ?? "", scope: asked.get("scope") ?? "", list: asked.get("list") ?? "", columns: asked.getAll("col") }, staff.permissions)
  if (!out || !isOutput(output)) return refuse("invalid")

  const taken = await takeOut(source, staff, out, output)
  if (!taken.ok) return refuse(taken.error)
  const { rows, count, names } = taken.data
  const file =
    output === "pdf"
      ? await tablePdf(tablePaper(table, out, { rows, sees: schoolsSeen(staff), by: staff.name, verb: "Exported", today: tanzaniaToday(), names }))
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
export async function printTable<Row>(page: TableSource<Row> | MadeTableSource<Row>, ask: TakeOutAsk): Promise<PrintAnswer> {
  const staff = await getStaffUser(await createClient())
  if (!staff.ok) return { ok: false, message: SIGNED_OUT }
  const refuse = (why: Refusal): PrintAnswer => ({ ok: false, message: refusalText(namesOf(page), why) })
  const shaped = typeof ask === "object" && ask !== null && [ask.year, ask.scope, ask.list].every((each) => typeof each === "string") && Array.isArray(ask.columns)
  if (!shaped) return refuse("invalid")
  const made = await sourceFor(page, staff.data, ask.year)
  if (!made.ok) return refuse(made.error)
  const source = made.data
  const table = seenTable(source.table, staff.data.permissions)
  const out = readAsk(table, ask, staff.data.permissions)
  if (!out) return refuse("invalid")
  const taken = await takeOut(source, staff.data, out, "print")
  if (!taken.ok) return refuse(taken.error)
  const { rows, count, names } = taken.data
  const paper = tablePaper(table, out, { rows, sees: schoolsSeen(staff.data), by: staff.data.name, verb: "Printed", today: tanzaniaToday(), names })
  return { ok: true, table: paper, count }
}
