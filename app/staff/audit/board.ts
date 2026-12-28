import { parseRows, type RowsPerPage } from "@/components/kit/rows"
import { DAY, matchesAdmission, parsePage, searchTerms, startsNameWord } from "@/lib/list-board"
import { AUDIT_AREAS, SYSTEM_ACTORS } from "@/lib/services/system-audit"
import {
  parseTableAddress,
  passesFilters,
  readRange,
  sortTable,
  writeTableAddress,
  type BoardColumn,
  type TableFilters,
  type TableSort,
  type ViewColumn,
} from "@/lib/table-board"

// The Audit list on the standard table (prototype XkxZ3XzbnXgR7FZoPeYtW5 v2):
// its columns, search, filters, sort and address, and which entries the page
// loads. Pure, so the server, the screen and the tests share one set of
// rules. The address holds the list (q, each column's filter, sort, dir,
// page, rows, open); which columns show is kept on the computer.

/** One entry as the list needs it. Its changes and details are read when it opens. */
export type AuditBoardRow = {
  id: number
  // As the database wrote it, so it sorts and pages exactly.
  at: string
  // The day in Tanzania, "YYYY-MM-DD", and the day and time as shown.
  day: string
  when: string
  actor: string
  event: string
  // The area's label.
  area: string
  // What it is about, and the line under it in the sheet, such as an agent's code.
  record: string
  caption: string | null
  admissionNumber: string | null
}

export type AuditColumnKey = "date" | "event" | "actor" | "area" | "record" | "admission"
export type AuditColumn = BoardColumn<AuditBoardRow> & ViewColumn & { key: AuditColumnKey }

// In the order the table shows them. Each key is kept in the view cookie and
// the address, so it never changes.
export const AUDIT_COLUMNS: readonly AuditColumn[] = [
  { key: "date", type: "date", value: (row) => row.day, sortValue: (row) => row.at },
  { key: "event", type: "text", value: (row) => row.event, always: true },
  { key: "actor", type: "text", value: (row) => row.actor },
  {
    key: "area",
    type: "choice",
    value: (row) => row.area,
    options: AUDIT_AREAS.map((area) => area.label),
    codes: Object.fromEntries(AUDIT_AREAS.map((area) => [area.label, area.value])),
  },
  { key: "record", type: "text", value: (row) => row.record },
  { key: "admission", type: "text", value: (row) => row.admissionNumber, hidden: true },
]

// 25 rows a page until this computer picks another number (prototype v2).
export const AUDIT_ROWS: RowsPerPage = 25

export type AuditBoardState = {
  q: string
  filters: TableFilters
  // null: the page's own order, the newest entry first.
  sort: TableSort | null
  page: number
  rows: RowsPerPage
  // The entry whose sheet is open.
  open: number | null
}

export const EMPTY_AUDIT_BOARD: AuditBoardState = { q: "", filters: {}, sort: null, page: 1, rows: AUDIT_ROWS, open: null }

// ---------- which entries the page loads ----------

/** The entries loaded: one record's whole history, or every entry between two days in Tanzania. An open end is null. */
export type AuditWindow = { record: string } | { from: string | null; to: string | null }

/** How far back the page reads until the Date filter asks for more. */
export const AUDIT_DAYS = 90

const ADMISSION_NUMBER = /^ADMSN-\d{5}$/i
const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The record a search names in full, by Admission Number or record id, or null. */
export function recordAsked(q: string): string | null {
  const typed = q.trim()
  if (ADMISSION_NUMBER.test(typed)) return typed.toUpperCase()
  return RECORD_ID.test(typed) ? typed.toLowerCase() : null
}

function daysBefore(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() - days)
  return at.toISOString().slice(0, 10)
}

/**
 * What the list loads. A full Admission Number or record id reads that
 * record's whole history. A Date filter that starts before the last 90 days,
 * or has no start, reads its own days; anything else reads the last 90 days,
 * which the browser narrows.
 */
export function auditWindow(state: Pick<AuditBoardState, "q" | "filters">, today: string): AuditWindow {
  const record = recordAsked(state.q)
  if (record) return { record }
  const start = daysBefore(today, AUDIT_DAYS - 1)
  const filter = state.filters.date
  const range = filter && "range" in filter ? readRange(filter.range) : null
  if (range && (range.from === "" || range.from < start)) return { from: range.from || null, to: range.to || null }
  return { from: start, to: null }
}

/** The window's name: two equal windows load the same entries. */
export function windowKey(window: AuditWindow): string {
  return "record" in window ? window.record : `${window.from ?? ""}..${window.to ?? ""}`
}

// ---------- search, filters and sort ----------

/** The words the list looks for in its rows; none when the search names a record, whose rows are the ones loaded. */
export function auditTerms(q: string): string[] {
  return recordAsked(q) ? [] : searchTerms(q)
}

/** Whether every word typed starts a part of the record's name or code, or is part of its Admission Number. */
export function matchesSearch(row: Pick<AuditBoardRow, "record" | "caption" | "admissionNumber">, terms: readonly string[]): boolean {
  return terms.every(
    (term) => startsNameWord(row.record, term) || startsNameWord(row.caption ?? "", term) || matchesAdmission(row.admissionNumber ?? "", term),
  )
}

/** Whether a row passes the search and every column's filter, leaving out `skip` (for that column's own list). */
export function passes(row: AuditBoardRow, state: Pick<AuditBoardState, "filters">, terms: readonly string[], skip?: string): boolean {
  return passesFilters(AUDIT_COLUMNS, row, state.filters, skip) && matchesSearch(row, terms)
}

const newestFirst = (a: AuditBoardRow, b: AuditBoardRow) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id)

/** The rows in the chosen order; with no sort, and for ties, the newest first. */
export function sortRows(rows: readonly AuditBoardRow[], sort: TableSort | null): AuditBoardRow[] {
  return sortTable(rows, AUDIT_COLUMNS, sort, newestFirst)
}

// ---------- the address ----------

type Params = { get(name: string): string | null; getAll(name: string): string[] }

/** What the address asks of the list. Anything unreadable means no filter, the page's own order and the first page. */
export function parseAuditBoard(params: Params, rows: RowsPerPage = AUDIT_ROWS): AuditBoardState {
  const { filters, sort } = parseTableAddress(params, AUDIT_COLUMNS)
  const open = params.get("open") ?? ""
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    filters,
    sort,
    page: parsePage(params.get("page")),
    rows: parseRows(params.get("rows")) ?? rows,
    open: /^\d{1,15}$/.test(open) ? Number(open) : null,
  }
}

/**
 * The address a link saved before the standard table means now, or null for a
 * link that is already current. It asked `from` and `to` for days, `actor` for
 * a staff id or a system actor's code, and `record` for an Admission Number
 * or a record id; the page number it named counted other pages. It never
 * named its rows per page, which every address auditHref writes does.
 */
export function currentAddress(params: URLSearchParams, nameOf: (staffId: string) => string | undefined): string | null {
  if (params.has("rows")) return null
  const [from, to] = ["from", "to"].map((name) => params.get(name) ?? "").map((day) => (DAY.test(day) ? day : ""))
  const actor = params.get("actor") ?? ""
  const system = SYSTEM_ACTORS.find((each) => each.value === actor)?.label
  const record = recordAsked(params.get("record") ?? "")
  if (!params.has("from") && !params.has("to") && !system && !RECORD_ID.test(actor) && !record) return null

  const next = new URLSearchParams(params)
  for (const name of ["from", "to", "page"]) next.delete(name)
  if (from || to) next.set("date", `${from}..${to}`)
  if (system || RECORD_ID.test(actor)) {
    const name = system ?? nameOf(actor.toLowerCase())
    if (name) next.set("actor", name)
    else next.delete("actor")
  }
  if (record) {
    next.set("q", record)
    next.delete("record")
  }
  return auditHref(parseAuditBoard(next))
}

/** The Audit page's address for a list. It always names its rows per page, so a shared address shows the same rows on any computer. */
export function auditHref(state: AuditBoardState): string {
  const params = new URLSearchParams()
  if (state.q.trim()) params.set("q", state.q)
  writeTableAddress(params, AUDIT_COLUMNS, { filters: state.filters, sort: state.sort })
  if (state.page > 1) params.set("page", String(state.page))
  params.set("rows", String(state.rows))
  if (state.open !== null) params.set("open", String(state.open))
  return `/staff/audit?${params}`
}
