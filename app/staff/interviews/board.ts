import type { InterviewFeeStatus, InterviewResult } from "@/lib/services/interviews"
import { DEFAULT_ROWS, parseRows, type RowsPerPage } from "@/components/kit/rows"
import { DAY, matchesAdmission, parsePage, parsePick, pickPasses, plain, sortBy, startsNameWord, UUID, writePick, type SortOf, type ValuePick } from "@/lib/list-board"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"

// The standard list page's shared rules, as this board's own (lib/list-board.ts).
export { admissionMarks, nameMarks, nextSort, pageCount, pageKeeping, pageOf, parseYear, searchTerms } from "@/lib/list-board"

// The Interviews list's search, filters, sort and pages, worked out in the
// browser over the whole enrollment year (prototype 1MpUKuX27V6pc1CS1z1URz
// v5). Pure, so the screen and its tests share one set of rules. The state
// lives in the address (year, q, date, class, result, fee, sent, sn, student,
// score, sort, dir, page, rows, open), so a list can be shared and Back works.
// Every column sorts and filters (#666 decision 12). Rows per page is
// also kept on the computer (a cookie) for the next visit. Class and Result take
// several values, comma-separated (prototype XmeNSdGyrZk4HWkgc7nJnW).

// Which results the list shows: no result yet, Passed, Conditional or Failed.
export type InterviewResultFilter = "none" | InterviewResult

export type BoardRow = {
  id: string
  leadId: string
  serialNumber: number
  admissionNumber: string
  studentName: string
  className: LeadClass
  dayOrBoarding: string
  // The day the S/N was issued, in Tanzania, "YYYY-MM-DD".
  registeredOn: string
  result: InterviewResult | null
  score: number | null
  feeStatus: InterviewFeeStatus
  // The day the result on show was last sent, in Tanzania; null when never
  // sent or changed since.
  sentOn: string | null
  // Whether its result can be sent now, so the row can be ticked to send by SMS.
  readyToSend: boolean
  // A closed lead stays on the list, marked with how it closed.
  closed: { text: string; declined: boolean } | null
}

export type SortKey = "sn" | "registered" | "name" | "class" | "result" | "score" | "fee" | "sent"
export type Sort = SortOf<SortKey>
export type SentFilter = "sent" | "not-sent"

export type BoardState = {
  q: string
  // "YYYY-MM-DD" registered on that day, or "" for any day.
  date: string
  classes: LeadClass[]
  // Any of these results; [] for every result.
  result: InterviewResultFilter[]
  fee: InterviewFeeStatus | ""
  sent: SentFilter | ""
  // The tick-box value lists of the S/N, Student and Score columns; "" stands for no score yet.
  sn: ValuePick | null
  student: ValuePick | null
  score: ValuePick | null
  // null: the page's own order, the newest registration first.
  sort: Sort | null
  page: number
  // Rows a page shows: 25, 50 or 100 (prototype XmeNSdGyrZk4HWkgc7nJnW v12).
  rows: RowsPerPage
  // The interview whose sheet is open.
  open: string | null
}

export const EMPTY_BOARD: BoardState = {
  q: "",
  date: "",
  classes: [],
  result: [],
  fee: "",
  sent: "",
  sn: null,
  student: null,
  score: null,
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
  return terms.every(
    (term) => startsNameWord(row.studentName, term) || matchesAdmission(row.admissionNumber, term) || term === String(row.serialNumber),
  )
}

// ---------- filters ----------

export type FilterKey = "date" | "classes" | "result" | "fee" | "sent" | "sn" | "student" | "score"

/** Whether a row passes the search and every filter, leaving out `skip` (for that filter's own counts). */
export function passes(row: BoardRow, state: BoardState, terms: readonly string[], skip?: FilterKey): boolean {
  if (skip !== "date" && state.date && row.registeredOn !== state.date) return false
  if (skip !== "classes" && state.classes.length > 0 && !state.classes.includes(row.className)) return false
  if (skip !== "result" && state.result.length > 0 && !state.result.some((want) => (want === "none" ? row.result === null : row.result === want))) return false
  if (skip !== "fee" && state.fee && row.feeStatus !== state.fee) return false
  if (skip !== "sent" && state.sent && (state.sent === "sent") !== (row.sentOn !== null)) return false
  if (skip !== "sn" && !pickPasses(state.sn, String(row.serialNumber))) return false
  if (skip !== "student" && !pickPasses(state.student, row.studentName)) return false
  if (skip !== "score" && !pickPasses(state.score, row.score === null ? "" : String(row.score))) return false
  return matchesSearch(row, terms)
}

/** Whether anything narrows the list: the search or any filter. */
export function narrowed(state: BoardState): boolean {
  return (
    state.q.trim() !== "" ||
    state.date !== "" ||
    state.classes.length > 0 ||
    state.result.length > 0 ||
    state.fee !== "" ||
    state.sent !== "" ||
    state.sn !== null ||
    state.student !== null ||
    state.score !== null
  )
}

// ---------- sort ----------

const RESULT_ORDER: readonly InterviewResult[] = ["Passed", "Conditional", "Failed"]

const SORT_VALUE: Record<SortKey, (row: BoardRow) => string | number | null> = {
  sn: (row) => row.serialNumber,
  registered: (row) => row.registeredOn,
  // Alphabetical, A to Z, read as search reads it: case and accents never split the order (Élia sorts with E).
  name: (row) => plain(row.studentName).trim(),
  class: (row) => LEAD_CLASSES.indexOf(row.className),
  result: (row) => (row.result === null ? null : RESULT_ORDER.indexOf(row.result)),
  score: (row) => row.score,
  fee: (row) => (row.feeStatus === "Paid" ? 0 : 1),
  sent: (row) => row.sentOn,
}

/**
 * The rows in the chosen order; with no sort, the newest registration (the
 * highest S/N) first. Empty values go last either way; ties keep the newest
 * first.
 */
export function sortRows(rows: readonly BoardRow[], sort: Sort | null): BoardRow[] {
  return sortBy(rows, sort, SORT_VALUE, (a, b) => b.serialNumber - a.serialNumber)
}

// ---------- the address ----------

type Params = { get(name: string): string | null; getAll?(name: string): string[] }

const RESULT_PARAMS: Record<string, InterviewResultFilter> = { none: "none", passed: "Passed", conditional: "Conditional", failed: "Failed" }
const RESULT_PARAM: Record<InterviewResultFilter, string> = { none: "none", Passed: "passed", Conditional: "conditional", Failed: "failed" }
// The results in the order the list names them.
export const RESULT_FILTERS: readonly InterviewResultFilter[] = ["none", "Passed", "Conditional", "Failed"]
const FEE_PARAMS: Record<string, InterviewFeeStatus> = { paid: "Paid", "not-paid": "Not Paid" }
const FEE_PARAM: Record<InterviewFeeStatus, string> = { Paid: "paid", "Not Paid": "not-paid" }
const SORT_KEYS: readonly SortKey[] = ["sn", "registered", "name", "class", "result", "score", "fee", "sent"]

/**
 * What the address asks of the list. Anything unreadable means no filter, the page's own order and the first page.
 * With no rows in the address, `rows` is what this computer last picked (its cookie), or 50.
 */
export function parseBoard(params: Params, rows: RowsPerPage = DEFAULT_ROWS): BoardState {
  const classes = (params.get("class") ?? "")
    .split(",")
    .filter((name): name is LeadClass => (LEAD_CLASSES as readonly string[]).includes(name))
  const sortKey = params.get("sort") as SortKey | null
  const dir = params.get("dir")
  const open = params.get("open")
  const sent = params.get("sent")
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    date: DAY.test(params.get("date") ?? "") ? params.get("date")! : "",
    classes: [...new Set(classes)],
    result: RESULT_FILTERS.filter((want) => (params.get("result") ?? "").split(",").some((part) => RESULT_PARAMS[part] === want)),
    fee: FEE_PARAMS[params.get("fee") ?? ""] ?? "",
    sent: sent === "sent" || sent === "not-sent" ? sent : "",
    sn: parsePick(params, "sn"),
    student: parsePick(params, "student"),
    score: parsePick(params, "score"),
    sort: sortKey && SORT_KEYS.includes(sortKey) && (dir === "asc" || dir === "desc") ? { key: sortKey, dir } : null,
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
  if (state.date) params.set("date", state.date)
  if (state.classes.length > 0) params.set("class", [...state.classes].sort((a, b) => LEAD_CLASSES.indexOf(a) - LEAD_CLASSES.indexOf(b)).join(","))
  if (state.result.length > 0) params.set("result", RESULT_FILTERS.filter((want) => state.result.includes(want)).map((want) => RESULT_PARAM[want]).join(","))
  if (state.fee) params.set("fee", FEE_PARAM[state.fee])
  if (state.sent) params.set("sent", state.sent)
  writePick(params, "sn", state.sn)
  writePick(params, "student", state.student)
  writePick(params, "score", state.score)
  if (state.sort) {
    params.set("sort", state.sort.key)
    params.set("dir", state.sort.dir)
  }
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
