import { DEFAULT_ROWS, parseRows, type RowsPerPage } from "@/components/kit/rows"
import { DAY, matchesNameOrAdmission, parsePage, parsePick, parseYear, pickPasses, plain, sortBy, UUID, writePick, type SortOf, type ValuePick } from "@/lib/list-board"
import { LEAD_CLASSES, LEAD_STATUSES, type LeadClass, type LeadStatus } from "@/lib/services/leads"

// The Students table of an agent's record page (#670, spec #666 decision 20,
// prototype B1nQxzuAU68nMuy94osFze v8): one admission year of the agent's
// students, searched, filtered, sorted and paged in the browser, as the
// Applicants list is. Pure, so the screen and its tests share one set of
// rules. The state lives in the address (year, q, applied, name, class,
// status, fee, sort, dir, page, rows, open); the year is read on the server.

export type StudentRow = {
  id: string
  admissionNumber: string
  // In capitals (owner rule).
  studentName: string
  className: LeadClass
  status: LeadStatus
  closed: boolean
  createdAt: string
  // The day it was applied for in Tanzania, "YYYY-MM-DD".
  appliedOn: string
  custodian: { name: string; phone: string; relationship: string | null } | null
  feePaid: boolean
  amountOff: number
}

export const FEE_VALUES = ["Paid", "Not paid"] as const
export type ValueKey = "name" | "class" | "status" | "fee"
export type SortKey = "applied" | "name" | "class" | "status" | "fee"
export type Sort = SortOf<SortKey>

export type StudentsState = {
  q: string
  // "YYYY-MM-DD": applied that day, or "".
  applied: string
  name: ValuePick | null
  class: ValuePick | null
  status: ValuePick | null
  fee: ValuePick | null
  // null: the newest application first.
  sort: Sort | null
  page: number
  rows: RowsPerPage
  // The student whose sheet is open.
  open: string | null
}

export const EMPTY_STUDENTS: StudentsState = {
  q: "",
  applied: "",
  name: null,
  class: null,
  status: null,
  fee: null,
  sort: null,
  page: 1,
  rows: DEFAULT_ROWS,
  open: null,
}

/** Each value column's value of a row, as its tick-box list holds it. */
export const VALUE_OF: Record<ValueKey, (row: StudentRow) => string> = {
  name: (row) => row.studentName,
  class: (row) => row.className,
  status: (row) => row.status,
  fee: (row) => (row.feePaid ? "Paid" : "Not paid"),
}

const ORDER: Partial<Record<ValueKey, readonly string[]>> = { class: LEAD_CLASSES, status: LEAD_STATUSES, fee: FEE_VALUES }

/** A value column's values in the order its list shows them: classes and statuses as the school orders them, names from A. */
export function orderValues(key: ValueKey, values: Iterable<string>): string[] {
  const order = ORDER[key]
  const unique = [...new Set(values)]
  return order ? unique.sort((a, b) => order.indexOf(a) - order.indexOf(b)) : unique.sort((a, b) => plain(a).localeCompare(plain(b)))
}

export type FilterKey = "applied" | ValueKey

/** Whether a row passes the search and every filter, leaving out `skip` (for that filter's own list). */
export function passes(row: StudentRow, state: StudentsState, terms: readonly string[], skip?: FilterKey): boolean {
  if (skip !== "applied" && state.applied && row.appliedOn !== state.applied) return false
  for (const key of ["name", "class", "status", "fee"] as const) {
    if (skip !== key && !pickPasses(state[key], VALUE_OF[key](row))) return false
  }
  return matchesNameOrAdmission(row, terms)
}

/** Whether anything narrows the table. */
export function narrowed(state: StudentsState): boolean {
  return state.q.trim() !== "" || state.applied !== "" || state.name !== null || state.class !== null || state.status !== null || state.fee !== null
}

const SORT_VALUE: Record<SortKey, (row: StudentRow) => string | number | null> = {
  applied: (row) => row.createdAt,
  name: (row) => plain(row.studentName).trim(),
  class: (row) => LEAD_CLASSES.indexOf(row.className),
  status: (row) => row.status,
  fee: (row) => (row.feePaid ? "Paid" : "Not paid"),
}

const newestFirst = (a: StudentRow, b: StudentRow) => (a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt < b.createdAt ? 1 : -1)

/** The rows in the chosen order; with no sort, the newest application first. */
export function sortStudents(rows: readonly StudentRow[], sort: Sort | null): StudentRow[] {
  return sortBy(rows, sort, SORT_VALUE, newestFirst)
}

// ---------- the address ----------

type Params = { get(name: string): string | null; getAll(name: string): string[] }
const SORT_KEYS: readonly SortKey[] = ["applied", "name", "class", "status", "fee"]

/** What the address asks of the table. Anything unreadable means no filter, the table's own order and the first page. */
export function parseStudents(params: Params, rows: RowsPerPage = DEFAULT_ROWS): StudentsState {
  const sortKey = params.get("sort") as SortKey | null
  const dir = params.get("dir")
  const open = params.get("open")
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    applied: DAY.test(params.get("applied") ?? "") ? params.get("applied")! : "",
    name: parsePick(params, "name"),
    class: parsePick(params, "class"),
    status: parsePick(params, "status"),
    fee: parsePick(params, "fee"),
    sort: sortKey && SORT_KEYS.includes(sortKey) && (dir === "asc" || dir === "desc") ? { key: sortKey, dir } : null,
    page: parsePage(params.get("page")),
    rows: parseRows(params.get("rows")) ?? rows,
    open: open && UUID.test(open) ? open.toLowerCase() : null,
  }
}

/** The address keys that are this page's own steps, which Back passes over to reach the page before the record. */
export const RECORD_STEPS = ["year", "q", "applied", "name", "class", "status", "fee", "sort", "dir", "page", "rows", "open"] as const

/** The year the address asks for, or undefined. */
export function parseStudentsYear(params: Params): number | undefined {
  return parseYear(params.get("year") ?? undefined)
}

/**
 * The record page's address for a year and a table: defaults left out, the
 * year only when asked for. Rows per page is left out only when it equals
 * `remembered`; null always writes it.
 */
export function agentRecordHref(agentId: string, year: number | null, state: Partial<StudentsState> = {}, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const full = { ...EMPTY_STUDENTS, ...state }
  const params = new URLSearchParams()
  if (year !== null) params.set("year", String(year))
  if (full.q.trim()) params.set("q", full.q)
  if (full.applied) params.set("applied", full.applied)
  writePick(params, "name", full.name)
  writePick(params, "class", full.class)
  writePick(params, "status", full.status)
  writePick(params, "fee", full.fee)
  if (full.sort) {
    params.set("sort", full.sort.key)
    params.set("dir", full.sort.dir)
  }
  if (full.page > 1) params.set("page", String(full.page))
  if (full.rows !== remembered) params.set("rows", String(full.rows))
  if (full.open) params.set("open", full.open)
  const query = params.toString()
  return query ? `/staff/agents/${agentId}?${query}` : `/staff/agents/${agentId}`
}
