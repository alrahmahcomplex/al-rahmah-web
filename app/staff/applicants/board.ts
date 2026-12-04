import { DEFAULT_ROWS, parseRows, type RowsPerPage } from "@/components/kit/rows"
import { DAY, matchesNameOrAdmission, parsePage, parsePick, pickPasses, plain, sortBy, UUID, writePick, type SortOf, type ValuePick } from "@/lib/list-board"
import {
  DAY_OR_BOARDING,
  LEAD_CLASSES,
  LEAD_STATUSES,
  SIBLING_FOLLOW_UPS,
  type DayOrBoarding,
  type LeadClass,
  type LeadStatus,
  type SiblingFollowUp,
} from "@/lib/services/leads"

// The Applicants list's search, filters, sort and pages, worked out in the
// browser over the whole enrollment year, as Interviews does (prototype
// D7FoCbSoow7QWMMDAf1MVf v5, the standard list page). Pure, so the screen and
// its tests share one set of rules. The state lives in the address (year, q,
// date, class, status, db, assignee, student, referral, next, due, sort, dir,
// page, rows, open), so a list can be shared and Back works. Every column
// sorts and filters (#666 decision 12). Two filters come only from links elsewhere:
// one import's applicants (import) and a Sibling follow-up count from Reports
// (sibling).

export type ApplicantRow = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  dayOrBoarding: DayOrBoarding
  status: LeadStatus
  // A closed applicant stays on the list, marked with how it closed.
  closed: { text: string; declined: boolean } | null
  // The day the application came in, in Tanzania, "YYYY-MM-DD".
  appliedOn: string
  // The newest first among applicants of the same day.
  createdAt: string
  // The agent's or Promo code it came with.
  referralCode: string | null
  importBatchId: string | null
  // The next step's title; null on a closed applicant or when it can't be read.
  nextStep: string | null
  // The open follow-up's date, "YYYY-MM-DD"; null when none is planned.
  followUpOn: string | null
  assignee: { id: string; name: string } | null
  // What the side sheet marks beside the status: Initially declined, Returning family, Imported.
  tags: string[]
}

export type SortKey = "applied" | "name" | "class" | "status" | "referral" | "next" | "followup" | "assignee"
export type Sort = SortOf<SortKey>

// Who an applicant is assigned to, in the Assignee column's list: nobody yet, or a staff member's id.
export const NOT_ASSIGNED = "none"

export type BoardState = {
  q: string
  // "YYYY-MM-DD" applied on that day, or "" for any day.
  date: string
  classes: LeadClass[]
  // Any of these statuses; [] for every status.
  status: LeadStatus[]
  db: DayOrBoarding | ""
  // Any of these assignees (NOT_ASSIGNED or staff ids); [] for everyone.
  assignee: string[]
  // The tick-box value lists of the Student, Referral and Next step columns; "" stands for no code or no next step.
  student: ValuePick | null
  referral: ValuePick | null
  next: ValuePick | null
  // "YYYY-MM-DD" a follow-up on that day, or "" for any.
  due: string
  // One import's applicants, from its "Show them in the list".
  importBatch: string | null
  // A Sibling follow-up count from Reports.
  sibling: SiblingFollowUp | null
  // null: the page's own order, the newest application first.
  sort: Sort | null
  page: number
  rows: RowsPerPage
  // The applicant whose sheet is open.
  open: string | null
}

export const EMPTY_BOARD: BoardState = {
  q: "",
  date: "",
  classes: [],
  status: [],
  db: "",
  assignee: [],
  student: null,
  referral: null,
  next: null,
  due: "",
  importBatch: null,
  sibling: null,
  sort: null,
  page: 1,
  rows: DEFAULT_ROWS,
  open: null,
}

// ---------- filters ----------

export type FilterKey = "date" | "classes" | "status" | "db" | "assignee" | "student" | "referral" | "next" | "due"

/**
 * Whether a row passes the search and every filter, leaving out `skip` (for
 * that filter's own counts). `siblingIds` holds the applicants a Sibling
 * follow-up count names, while the list shows one.
 */
export function passes(
  row: ApplicantRow,
  state: BoardState,
  terms: readonly string[],
  siblingIds: ReadonlySet<string> | null = null,
  skip?: FilterKey,
): boolean {
  if (skip !== "date" && state.date && row.appliedOn !== state.date) return false
  if (skip !== "classes" && state.classes.length > 0 && !state.classes.includes(row.className)) return false
  if (skip !== "status" && state.status.length > 0 && !state.status.includes(row.status)) return false
  if (skip !== "db" && state.db && row.dayOrBoarding !== state.db) return false
  if (
    skip !== "assignee" &&
    state.assignee.length > 0 &&
    !state.assignee.some((want) => (want === NOT_ASSIGNED ? row.assignee === null : row.assignee?.id === want))
  ) {
    return false
  }
  if (skip !== "student" && !pickPasses(state.student, row.studentName)) return false
  if (skip !== "referral" && !pickPasses(state.referral, row.referralCode ?? "")) return false
  if (skip !== "next" && !pickPasses(state.next, row.nextStep ?? "")) return false
  if (skip !== "due" && state.due && row.followUpOn !== state.due) return false
  if (state.importBatch && row.importBatchId !== state.importBatch) return false
  if (state.sibling && !siblingIds?.has(row.id)) return false
  return matchesNameOrAdmission(row, terms)
}

/** Whether anything narrows the list: the search, a filter, or a link's filter. */
export function narrowed(state: BoardState): boolean {
  return (
    state.q.trim() !== "" ||
    state.date !== "" ||
    state.classes.length > 0 ||
    state.status.length > 0 ||
    state.db !== "" ||
    state.assignee.length > 0 ||
    state.student !== null ||
    state.referral !== null ||
    state.next !== null ||
    state.due !== "" ||
    state.importBatch !== null ||
    state.sibling !== null
  )
}

// ---------- sort ----------

const SORT_VALUE: Record<SortKey, (row: ApplicantRow) => string | number | null> = {
  applied: (row) => row.createdAt,
  // Alphabetical, read as search reads it: case and accents never split the order.
  name: (row) => plain(row.studentName).trim(),
  class: (row) => LEAD_CLASSES.indexOf(row.className),
  status: (row) => LEAD_STATUSES.indexOf(row.status),
  referral: (row) => row.referralCode,
  next: (row) => (row.nextStep ? plain(row.nextStep) : null),
  followup: (row) => row.followUpOn,
  assignee: (row) => (row.assignee ? plain(row.assignee.name) : null),
}

const newestFirst = (a: ApplicantRow, b: ApplicantRow) => (a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : a.createdAt < b.createdAt ? 1 : -1)

/** The rows in the chosen order; with no sort, the newest application first. Empty values go last either way. */
export function sortRows(rows: readonly ApplicantRow[], sort: Sort | null): ApplicantRow[] {
  return sortBy(rows, sort, SORT_VALUE, newestFirst)
}

// ---------- the address ----------

type Params = { get(name: string): string | null; getAll?(name: string): string[] }

const STATUS_PARAM: Record<LeadStatus, string> = { Applied: "applied", Visited: "visited", Interviewed: "interviewed", Enrolled: "enrolled", Declined: "declined" }
const DB_PARAM: Record<DayOrBoarding, string> = { Day: "day", Boarding: "boarding" }
const SORT_KEYS: readonly SortKey[] = ["applied", "name", "class", "status", "referral", "next", "followup", "assignee"]
const listOf = (param: string | null) => (param ?? "").split(",").filter(Boolean)

/**
 * What the address asks of the list. Anything unreadable means no filter, the page's own order and the first page.
 * With no rows in the address, `rows` is what this computer last picked (its cookie), or 50.
 */
export function parseBoard(params: Params, rows: RowsPerPage = DEFAULT_ROWS): BoardState {
  const classes = listOf(params.get("class")).filter((name): name is LeadClass => (LEAD_CLASSES as readonly string[]).includes(name))
  const statuses = listOf(params.get("status"))
  const sortKey = params.get("sort") as SortKey | null
  const dir = params.get("dir")
  const open = params.get("open")
  const batch = params.get("import")
  const sibling = params.get("sibling")
  const db = params.get("db")
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    date: DAY.test(params.get("date") ?? "") ? params.get("date")! : "",
    classes: [...new Set(classes)],
    status: LEAD_STATUSES.filter((status) => statuses.includes(STATUS_PARAM[status])),
    db: DAY_OR_BOARDING.find((each) => DB_PARAM[each] === db) ?? "",
    assignee: [...new Set(listOf(params.get("assignee")).filter((each) => each === NOT_ASSIGNED || UUID.test(each)).map((each) => each.toLowerCase()))],
    student: parsePick(params, "student"),
    referral: parsePick(params, "referral"),
    next: parsePick(params, "next"),
    due: DAY.test(params.get("due") ?? "") ? params.get("due")! : "",
    importBatch: batch && UUID.test(batch) ? batch.toLowerCase() : null,
    sibling: (SIBLING_FOLLOW_UPS as readonly string[]).includes(sibling ?? "") ? (sibling as SiblingFollowUp) : null,
    sort: sortKey && SORT_KEYS.includes(sortKey) && (dir === "asc" || dir === "desc") ? { key: sortKey, dir } : null,
    page: parsePage(params.get("page")),
    rows: parseRows(params.get("rows")) ?? rows,
    open: open && UUID.test(open) ? open.toLowerCase() : null,
  }
}

/**
 * The address's query for a list, without the year: defaults are left out.
 * Rows per page is left out only when it equals `remembered`; null always
 * writes it (the list's own addresses, so a shared one shows the same rows).
 */
export function boardQuery(state: BoardState, remembered: RowsPerPage | null = DEFAULT_ROWS): URLSearchParams {
  const params = new URLSearchParams()
  if (state.q.trim()) params.set("q", state.q)
  if (state.date) params.set("date", state.date)
  if (state.classes.length > 0) params.set("class", [...state.classes].sort((a, b) => LEAD_CLASSES.indexOf(a) - LEAD_CLASSES.indexOf(b)).join(","))
  if (state.status.length > 0) params.set("status", LEAD_STATUSES.filter((status) => state.status.includes(status)).map((status) => STATUS_PARAM[status]).join(","))
  if (state.db) params.set("db", DB_PARAM[state.db])
  if (state.assignee.length > 0) params.set("assignee", state.assignee.join(","))
  writePick(params, "student", state.student)
  writePick(params, "referral", state.referral)
  writePick(params, "next", state.next)
  if (state.due) params.set("due", state.due)
  if (state.importBatch) params.set("import", state.importBatch)
  if (state.sibling) params.set("sibling", state.sibling)
  if (state.sort) {
    params.set("sort", state.sort.key)
    params.set("dir", state.sort.dir)
  }
  if (state.page > 1) params.set("page", String(state.page))
  if (state.rows !== remembered) params.set("rows", String(state.rows))
  if (state.open) params.set("open", state.open)
  return params
}

/** The Applicants address for a list; without a year, the page picks one (the current admission year, or the year a link names). */
export function applicantsHref(year: number | null, state: Partial<BoardState> = {}, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const rest = boardQuery({ ...EMPTY_BOARD, ...state }, remembered).toString()
  const query = [year === null ? "" : `year=${year}`, rest].filter(Boolean).join("&")
  return query ? `/staff/applicants?${query}` : "/staff/applicants"
}
