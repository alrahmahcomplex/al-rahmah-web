import type { InterviewFeeStatus, InterviewResult } from "@/lib/services/interviews"
import { DEFAULT_ROWS, parseRows, type RowsPerPage } from "@/components/kit/rows"
import { matchesAdmission, parsePage, startsNameWord, UUID } from "@/lib/list-board"
import { DAY_OR_BOARDING, LEAD_CLASSES, STUDENT_GENDERS, type DayOrBoarding, type LeadClass, type StudentGender } from "@/lib/services/leads"
import {
  parseTableAddress,
  passesFilters,
  sortTable,
  writeTableAddress,
  type BoardColumn,
  type TableFilters,
  type TableSort,
  type ViewColumn,
} from "@/lib/table-board"

// The standard list page's shared rules, as this board's own (lib/list-board.ts).
export { admissionMarks, nameMarks, nextSort, pageCount, pageKeeping, pageOf, parseYear, searchTerms } from "@/lib/list-board"

// The Interviews list on the standard table (spec #794, prototype v10): its
// columns, search, filters, sort and pages, worked out in the browser over
// the whole enrollment year. Pure, so the screen and its tests share one set
// of rules. The state lives in the address (year, q, each column's filter,
// sort, dir, page, rows, open), so a list can be shared and Back works. Every
// address the list wrote before keeps its rows: the columns read today's
// filter names word for word, and `date=D` reads as Registered from D to D.
// Which columns show is kept on the computer (Change view, a cookie), and so
// is rows per page.

export type BoardRow = {
  id: string
  leadId: string
  serialNumber: number
  admissionNumber: string
  studentName: string
  className: LeadClass
  dayOrBoarding: DayOrBoarding
  gender: StudentGender | null
  // "Open", or how the lead closed (closedState): "Declined", "Inactive", "Declined and Archived".
  status: string
  // The day the S/N was issued, in Tanzania, "YYYY-MM-DD".
  registeredOn: string
  // The day of the interview, "YYYY-MM-DD"; null until a result is recorded.
  interviewedOn: string | null
  result: InterviewResult | null
  score: number | null
  feeStatus: InterviewFeeStatus
  // The day the result on show was last sent, in Tanzania; null when never
  // sent or changed since.
  sentOn: string | null
  // Whether its result can be sent now, so the row can be ticked to send by SMS.
  readyToSend: boolean
  // A closed lead stays on the list, its name faded, marked with how it closed.
  closed: { text: string; declined: boolean } | null
}

// The Status column's options: open, then each way a lead closes.
export const STATUS_OPTIONS = ["Open", "Declined", "Inactive", "Archived", "Declined and Inactive", "Declined and Archived"] as const
export const RESULT_OPTIONS: readonly InterviewResult[] = ["Passed", "Conditional", "Failed"]
export const FEE_OPTIONS: readonly InterviewFeeStatus[] = ["Paid", "Not Paid"]
export const SENT_OPTIONS = ["Sent", "Not sent"] as const

export type ColumnKey =
  "sn" | "registered" | "student" | "admission" | "status" | "gender" | "class" | "boarding" | "interviewed" | "result" | "score" | "fee" | "sent"

export type InterviewColumn = BoardColumn<BoardRow> & ViewColumn & { key: ColumnKey }

// The columns in the order the table shows them (spec #794, Interviews
// columns). Each key is kept in the view cookie, so it never changes. The
// params and codes are the ones the list's addresses have always used.
export const INTERVIEW_COLUMNS: readonly InterviewColumn[] = [
  { key: "sn", type: "number", value: (row) => row.serialNumber },
  {
    key: "registered",
    type: "date",
    value: (row) => row.registeredOn,
    param: "date",
    sortParam: "registered",
    hidden: true,
  },
  {
    key: "student",
    type: "text",
    value: (row) => row.studentName,
    sortParam: "name",
    always: true,
  },
  {
    key: "admission",
    type: "text",
    value: (row) => row.admissionNumber,
    hidden: true,
  },
  {
    key: "status",
    type: "choice",
    value: (row) => row.status,
    options: STATUS_OPTIONS,
    hidden: true,
  },
  {
    key: "gender",
    type: "choice",
    value: (row) => row.gender,
    options: STUDENT_GENDERS,
    hidden: true,
  },
  {
    key: "class",
    type: "class",
    value: (row) => row.className,
    options: LEAD_CLASSES,
  },
  {
    key: "boarding",
    type: "choice",
    value: (row) => row.dayOrBoarding,
    options: DAY_OR_BOARDING,
  },
  { key: "interviewed", type: "date", value: (row) => row.interviewedOn },
  {
    key: "result",
    type: "choice",
    value: (row) => row.result,
    options: RESULT_OPTIONS,
    codes: { Passed: "passed", Conditional: "conditional", Failed: "failed" },
  },
  { key: "score", type: "number", value: (row) => row.score },
  {
    key: "fee",
    type: "choice",
    value: (row) => row.feeStatus,
    options: FEE_OPTIONS,
    codes: { Paid: "paid", "Not Paid": "not-paid" },
  },
  {
    key: "sent",
    type: "choice",
    value: (row) => (row.sentOn === null ? "Not sent" : "Sent"),
    options: SENT_OPTIONS,
    codes: { Sent: "sent", "Not sent": "not-sent" },
    // By the day it was sent, as before; never sent goes last.
    sortValue: (row) => row.sentOn,
  },
]

export type BoardState = {
  q: string
  // Each column's filter, by column key.
  filters: TableFilters
  // null: the page's own order, the newest registration first.
  sort: TableSort | null
  page: number
  // Rows a page shows: 25, 50 or 100 (prototype XmeNSdGyrZk4HWkgc7nJnW v12).
  rows: RowsPerPage
  // The interview whose sheet is open.
  open: string | null
}

export const EMPTY_BOARD: BoardState = {
  q: "",
  filters: {},
  sort: null,
  page: 1,
  rows: DEFAULT_ROWS,
  open: null,
}

// ---------- search ----------

/**
 * Whether a row answers the search: every word typed is the start of a part
 * of the name, in any order, or part of the Admission Number, or the S/N.
 * "ali" finds Ally but not Khalid; "142" finds ADMSN-00142 and S/N 142.
 */
export function matchesSearch(row: Pick<BoardRow, "studentName" | "admissionNumber" | "serialNumber">, terms: readonly string[]): boolean {
  if (terms.length === 0) return true
  return terms.every((term) => startsNameWord(row.studentName, term) || matchesAdmission(row.admissionNumber, term) || term === String(row.serialNumber))
}

// ---------- filters and sort ----------

/** Whether a row passes the search and every column's filter, leaving out `skip` (for that column's own list). */
export function passes(row: BoardRow, state: Pick<BoardState, "filters">, terms: readonly string[], skip?: string): boolean {
  return passesFilters(INTERVIEW_COLUMNS, row, state.filters, skip) && matchesSearch(row, terms)
}

/**
 * The rows in the chosen order; with no sort, the newest registration (the
 * highest S/N) first. Empty values go last either way; ties keep the newest
 * first.
 */
export function sortRows(rows: readonly BoardRow[], sort: TableSort | null): BoardRow[] {
  return sortTable(rows, INTERVIEW_COLUMNS, sort, (a, b) => b.serialNumber - a.serialNumber)
}

// ---------- the address ----------

type Params = {
  get(name: string): string | null
  getAll(name: string): string[]
}

/**
 * What the address asks of the list. Anything unreadable means no filter, the page's own order and the first page.
 * With no rows in the address, `rows` is what this computer last picked (its cookie), or 50.
 */
export function parseBoard(params: Params, rows: RowsPerPage = DEFAULT_ROWS): BoardState {
  const { filters, sort } = parseTableAddress(params, INTERVIEW_COLUMNS)
  const open = params.get("open")
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    filters,
    sort,
    page: parsePage(params.get("page")),
    rows: parseRows(params.get("rows")) ?? rows,
    open: open && UUID.test(open) ? open : null,
  }
}

/**
 * The address's query for a list, without the year: defaults are left out.
 * Rows per page is left out only when it equals `remembered`; null always
 * writes it. The list writes its own address with null, so a shared or saved
 * address shows the same rows on any computer; a link into the list from
 * elsewhere leaves 50 out, so the computer's own pick applies.
 */
export function boardQuery(state: BoardState, remembered: RowsPerPage | null = DEFAULT_ROWS): URLSearchParams {
  const params = new URLSearchParams()
  if (state.q.trim()) params.set("q", state.q)
  writeTableAddress(params, INTERVIEW_COLUMNS, {
    filters: state.filters,
    sort: state.sort,
  })
  if (state.page > 1) params.set("page", String(state.page))
  if (state.rows !== remembered) params.set("rows", String(state.rows))
  if (state.open) params.set("open", state.open)
  return params
}

/** The Interviews address for a year and a list. */
export function interviewsHref(year: number, state: BoardState = EMPTY_BOARD, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const rest = boardQuery(state, remembered).toString()
  return `/staff/interviews?year=${year}${rest ? `&${rest}` : ""}`
}

// The year the screen opens on: the current admission year when it has
// registrations. Interviews run ahead of the intake they are for, so when it
// has none, the next year that has some; failing that the latest one, and with
// no registrations at all, the current admission year.
export function defaultInterviewYear(years: readonly number[], currentYear: number): number {
  if (years.includes(currentYear)) return currentYear
  const later = years.filter((year) => year > currentYear)
  if (later.length > 0) return Math.min(...later)
  return years.length > 0 ? Math.max(...years) : currentYear
}
