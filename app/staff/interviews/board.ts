import type { InterviewFeeStatus, InterviewResult } from "@/lib/services/interviews"
import { DEFAULT_ROWS, type RowsPerPage } from "@/components/kit/rows"
import { matchesAdmission, startsNameWord } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import { DAY_OR_BOARDING, LEAD_CLASSES, STUDENT_GENDERS, type DayOrBoarding, type LeadClass, type StudentGender } from "@/lib/services/leads"
import { EMPTY_TABLE, parseTableState, tableQuery, type PageColumn, type TablePage, type TableState } from "@/lib/table-page"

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

// The columns in the order the table shows them (spec #794, Interviews
// columns). Each key is kept in the view cookie, so it never changes. The
// params and codes are the ones the list's addresses have always used.
export const INTERVIEW_COLUMNS: readonly PageColumn<BoardRow, ColumnKey>[] = [
  { key: "sn", label: "S/N", type: "number", value: (row) => row.serialNumber, noun: "numbers" },
  {
    key: "registered",
    label: "Registered",
    type: "date",
    value: (row) => row.registeredOn,
    param: "date",
    sortParam: "registered",
    hidden: true,
  },
  {
    key: "student",
    label: "Student",
    noun: "students",
    type: "text",
    value: (row) => row.studentName,
    sortParam: "name",
    always: true,
  },
  {
    key: "admission",
    label: "Admission Number",
    noun: "numbers",
    type: "text",
    value: (row) => row.admissionNumber,
    hidden: true,
  },
  {
    key: "status",
    label: "Status",
    type: "choice",
    value: (row) => row.status,
    options: STATUS_OPTIONS,
    hidden: true,
  },
  {
    key: "gender",
    label: "Gender",
    noneLabel: "Not given",
    noneOption: "Not given",
    type: "choice",
    value: (row) => row.gender,
    options: STUDENT_GENDERS,
    hidden: true,
  },
  {
    key: "class",
    label: "Class",
    type: "class",
    value: (row) => row.className,
    options: LEAD_CLASSES,
  },
  {
    key: "boarding",
    label: "Day or boarding",
    type: "choice",
    value: (row) => row.dayOrBoarding,
    options: DAY_OR_BOARDING,
  },
  { key: "interviewed", label: "Interviewed", type: "date", value: (row) => row.interviewedOn, noneLabel: "Not yet" },
  {
    key: "result",
    label: "Result",
    noneLabel: "No result yet",
    noneOption: "No result yet",
    type: "choice",
    value: (row) => row.result,
    options: RESULT_OPTIONS,
    codes: { Passed: "passed", Conditional: "conditional", Failed: "failed" },
  },
  { key: "score", label: "Score", type: "number", value: (row) => row.score, noneLabel: "–", noun: "scores", written: (score) => `${score}%` },
  {
    key: "fee",
    label: "Interview fee",
    type: "choice",
    value: (row) => row.feeStatus,
    options: FEE_OPTIONS,
    codes: { Paid: "paid", "Not Paid": "not-paid" },
  },
  {
    key: "sent",
    label: "Result sent",
    noneLabel: "Not sent",
    type: "choice",
    value: (row) => (row.sentOn === null ? "Not sent" : "Sent"),
    options: SENT_OPTIONS,
    codes: { Sent: "sent", "Not sent": "not-sent" },
    // By the day it was sent, as before; never sent goes last.
    sortValue: (row) => row.sentOn,
    // A file and the printed page say the day.
    file: (row) => (row.sentOn === null ? null : formatDate(row.sentOn)),
    optionWords: (options) => `Result ${options.map((option) => option.toLowerCase()).join(", ")}`,
  },
]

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

/** The page as the standard table's shared parts take it (lib/table-page.ts, app/staff/_table). */
export const INTERVIEWS_TABLE: TablePage<BoardRow, ColumnKey> = {
  key: "interviews",
  title: "Interviews",
  nouns: ["interview", "interviews"],
  columns: INTERVIEW_COLUMNS,
  matches: matchesSearch,
  // The newest registration (the highest S/N) first.
  order: (a, b) => b.serialNumber - a.serialNumber,
  yearly: true,
}

// ---------- the address ----------

export const parseBoard = (params: Parameters<typeof parseTableState>[1], rows?: RowsPerPage): TableState => parseTableState(INTERVIEWS_TABLE, params, rows)

export const boardQuery = (state: TableState, remembered?: RowsPerPage | null): URLSearchParams => tableQuery(INTERVIEWS_TABLE, state, remembered)

/** The Interviews address for a year and a list. */
export function interviewsHref(year: number, state: TableState = EMPTY_TABLE, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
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
