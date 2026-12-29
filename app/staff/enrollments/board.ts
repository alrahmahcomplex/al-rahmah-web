import { DEFAULT_ROWS, type RowsPerPage } from "@/components/kit/rows"
import { spacedPhone, tzs } from "@/lib/format"
import { matchesAdmission, startsNameWord } from "@/lib/list-board"
import { FEE_DISCOUNT_NAMES } from "@/lib/services/discounts"
import type { EnrolledBy, EnrollmentCustodian, EnrollmentListItem } from "@/lib/services/enrollment-list"
import { DAY_OR_BOARDING, LEAD_CLASSES, STUDENT_GENDERS } from "@/lib/services/leads"
import { EMPTY_TABLE, parseTableState, seenTable, tableQuery, type FullTableColumn, type PageColumn, type TablePage, type TableState } from "@/lib/table-page"

// The Enrollments list on the standard table (#825, prototype v6): its
// columns, search, filters, sort and pages, worked out in the browser over the
// whole Enrollment year, as Interviews' board.ts. Pure, so the screen and its
// tests share one set of rules. The state lives in the address.
//
// The table is made for the person reading and for the year on show:
// `enrollmentsTable({ money, streams })`. With payments.view it has the money
// columns and Status says the Seat priority. Without, those columns don't
// exist and Status is Enrolled or Holding a seat. `streams` are the names the
// Stream filter offers, which differ from year to year.

export type BoardRow = EnrollmentListItem & {
  id: string
  /** Only in Export and Print's Full table (table-source.ts). The page's own rows never hold it. */
  custodian?: EnrollmentCustodian
}

/** The students as rows, each name in capitals however it was typed. */
export const boardRows = (students: readonly EnrollmentListItem[]): BoardRow[] =>
  students.map((student) => ({ ...student, id: student.leadId, studentName: student.studentName.toUpperCase() }))

/** Whether the next instalment is late: from the day after its due date. `today` is Tanzania's, "YYYY-MM-DD". */
export const nextIsOverdue = (row: Pick<BoardRow, "money">, today: string): boolean => !!row.money?.next && row.money.next.due < today

export const STATUS_WITH_MONEY = ["Enrolled", "First instalment", "Deposit"] as const
export const STATUS_WITHOUT = ["Enrolled", "Holding a seat"] as const
export const ENROLLED_BY_WORDS: Record<EnrolledBy, string> = {
  payment: "Payment",
  academic_year_start: "Academic-year start",
  fee_waived: "Fee waived",
  import: "Import",
}
export const DISCOUNT_OPTIONS = [`${FEE_DISCOUNT_NAMES.sibling} 10%`, `${FEE_DISCOUNT_NAMES.staff_child} 25%`, `${FEE_DISCOUNT_NAMES.qualified_orphan} 100%`] as const
export const NEXT_OPTIONS = ["1st", "2nd", "3rd"] as const

export type ColumnKey =
  | "status"
  | "since"
  | "student"
  | "admission"
  | "class"
  | "boarding"
  | "stream"
  | "gender"
  | "enrolled_by"
  | "fee"
  | "discount"
  | "paid"
  | "balance"
  | "next"
  | "due"

export type EnrollmentsTable = TablePage<BoardRow, ColumnKey>

// The six money columns, and Enrolled by: "Fee waived" and "Payment" say what
// the fee and the discount are, so it goes with them.
const MONEY: PageColumn<BoardRow>["needsToSee"] = {
  permission: "payments.view",
  without: (row) => ({ ...row, money: null }),
}

// What Full table adds in Export and Print (#826). Everyone on the page may
// take the custodian's name; the phone needs leads.export.
const FULL_TABLE: readonly FullTableColumn<BoardRow>[] = [
  { key: "custodian", label: "Custodian", noneLabel: "No custodian on file", type: "text", value: (row) => row.custodian?.name?.toUpperCase() ?? null },
  {
    key: "custodian_phone",
    label: "Custodian phone",
    type: "text",
    value: (row) => (row.custodian?.phone ? spacedPhone(row.custodian.phone) : null),
    needsToTakeOut: "leads.export",
  },
]

export const NOUNS = ["student", "students"] as const

// ---------- the Stream filter's address ----------

// Staff name their streams, so a label can hold the address's own comma, or be its word for no value.
const streamCode = (name: string) => (/[,%]/.test(name) || name === "none" ? `%${encodeURIComponent(name)}` : name)
const streamOf = (code: string) => {
  if (!code.startsWith("%")) return code
  try {
    return decodeURIComponent(code.slice(1))
  } catch {
    return code
  }
}

const prefixed = (label: string, none?: string) => (options: readonly string[]) => `${label}: ${options.map((option) => (option === "" ? (none ?? "None") : option)).join(", ")}`

const WAITING = "Waiting for a stream"

/** The page's table for a person who sees the money or doesn't, in a year with these streams. */
export function enrollmentsTable({ money, streams }: { money: boolean; streams: readonly string[] }): EnrollmentsTable {
  const columns: PageColumn<BoardRow, ColumnKey>[] = [
    { key: "status", label: "Status", type: "choice", value: (row) => row.status, options: money ? STATUS_WITH_MONEY : STATUS_WITHOUT },
    { key: "since", label: "Since", type: "date", value: (row) => row.since },
    { key: "student", label: "Student", noun: "students", type: "text", value: (row) => row.studentName, sortParam: "name", always: true },
    { key: "admission", label: "Admission Number", noun: "numbers", type: "text", value: (row) => row.admissionNumber, hidden: true },
    { key: "class", label: "Class", type: "class", value: (row) => row.className, options: LEAD_CLASSES },
    { key: "boarding", label: "Day or boarding", type: "choice", value: (row) => row.dayOrBoarding, options: DAY_OR_BOARDING },
    {
      key: "stream",
      label: "Stream",
      noneLabel: WAITING,
      noneOption: WAITING,
      type: "choice",
      value: (row) => row.stream,
      options: streams,
      codes: Object.fromEntries(streams.map((name) => [name, streamCode(name)])),
      optionWords: prefixed("Stream", WAITING),
    },
    { key: "gender", label: "Gender", noneLabel: "Not given", noneOption: "Not given", type: "choice", value: (row) => row.gender, options: STUDENT_GENDERS, hidden: true },
    {
      key: "enrolled_by",
      label: "Enrolled by",
      noneLabel: "Not yet",
      noneOption: "Not yet",
      type: "choice",
      value: (row) => (row.money?.enrolledBy ? ENROLLED_BY_WORDS[row.money.enrolledBy] : null),
      options: Object.values(ENROLLED_BY_WORDS),
      param: "by",
      optionWords: prefixed("Enrolled by", "Not yet"),
      hidden: true,
      needsToSee: MONEY,
    },
    // Empty only in a year with no Fee schedule, where a student imported as Enrolled can still be listed.
    { key: "fee", label: "School fee", noneLabel: "No fee schedule", type: "number", value: (row) => row.money?.schoolFee ?? null, written: (value) => tzs(Number(value)), needsToSee: MONEY },
    {
      key: "discount",
      label: "Discount",
      noneLabel: "None",
      noneOption: "None",
      type: "choice",
      value: (row) => (row.money?.discount ? `${FEE_DISCOUNT_NAMES[row.money.discount.kind]} ${row.money.discount.percent}%` : null),
      options: DISCOUNT_OPTIONS,
      needsToSee: MONEY,
    },
    { key: "paid", label: "Paid", type: "number", value: (row) => row.money?.totalPaid ?? null, written: (value) => tzs(Number(value)), needsToSee: MONEY },
    { key: "balance", label: "Balance", type: "number", value: (row) => row.money?.balance ?? null, written: (value) => tzs(Number(value)), needsToSee: MONEY },
    {
      key: "next",
      label: "Next instalment",
      type: "choice",
      value: (row) => (row.money?.next ? NEXT_OPTIONS[row.money.next.number - 1] : null),
      options: NEXT_OPTIONS,
      optionWords: prefixed("Next instalment"),
      needsToSee: MONEY,
    },
    { key: "due", label: "Due", type: "date", value: (row) => row.money?.next?.due ?? null, needsToSee: MONEY },
  ]
  return {
    key: "enrollments",
    // The two have different columns, so on a shared computer they don't share a saved view.
    viewKey: money ? "enrollments" : "enrollments-plain",
    title: "Enrollments",
    nouns: NOUNS,
    columns,
    fullTable: FULL_TABLE,
    matches: matchesSearch,
    order: newestFirst,
    yearly: true,
  }
}

/** Every column a file from this page can hold, whoever exported it: what Import reads. */
export const ENROLLMENT_FILE_COLUMNS: readonly (PageColumn<BoardRow> | FullTableColumn<BoardRow>)[] = [...enrollmentsTable({ money: true, streams: [] }).columns, ...FULL_TABLE]

/** Every column's name, by key, for the Activity log. A key is kept in the view cookie and in the export record (record_table_export), so it never changes. */
export const ENROLLMENT_COLUMN_LABELS: Readonly<Record<string, string>> = Object.fromEntries(ENROLLMENT_FILE_COLUMNS.map(({ key, label }) => [key, label]))

// ---------- search and order ----------

/** Every word typed is the start of a part of the name, in any order, or part of the Admission Number. */
export function matchesSearch(row: Pick<BoardRow, "studentName" | "admissionNumber">, terms: readonly string[]): boolean {
  return terms.every((term) => startsNameWord(row.studentName, term) || matchesAdmission(row.admissionNumber, term))
}

/** The newest Since first. The same day keeps the server's order, the newest student first. */
function newestFirst(a: BoardRow, b: BoardRow): number {
  const [x, y] = [a.since ?? "", b.since ?? ""]
  return x < y ? 1 : x > y ? -1 : 0
}

// ---------- the address ----------

/** The Enrollments address for a year and a list. */
export function enrollmentsHref(table: EnrollmentsTable, year: number, state: TableState = EMPTY_TABLE, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const rest = tableQuery(table, state, remembered).toString()
  return `/staff/enrollments?year=${year}${rest ? `&${rest}` : ""}`
}

/** The list an address asks for, read without knowing the year's streams: those its Stream filter names are taken as they are. */
export function parseEnrollments(params: URLSearchParams, money: boolean): { table: EnrollmentsTable; state: TableState } {
  const streams = (params.get("stream") ?? "").split(",").filter((code) => code && code !== "none").map(streamOf)
  const table = seenTable(enrollmentsTable({ money, streams }), money ? ["payments.view"] : [])
  return { table, state: parseTableState(table, params) }
}
