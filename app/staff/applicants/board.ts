import { DEFAULT_ROWS, type RowsPerPage } from "@/components/kit/rows"
import { spacedPhone } from "@/lib/format"
import { matchesNameOrAdmission, UUID } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import {
  DAY_OR_BOARDING,
  LEAD_CLASSES,
  LEAD_STATUSES,
  SIBLING_FOLLOW_UPS,
  STUDENT_GENDERS,
  type DayOrBoarding,
  type LeadClass,
  type LeadClosure,
  type LeadStatus,
  type SiblingFollowUp,
  type StudentGender,
} from "@/lib/services/leads"
import { EMPTY_TABLE, tableQuery, type PageColumn, type TablePage, type TableState } from "@/lib/table-page"

// The Applicants list on the standard table (#819): its columns, search and
// filters, worked out in the browser over the whole enrollment year. Pure, so
// the screen, the files and their tests share one set of rules. The state
// lives in the address (year, q, each column's filter, import, sibling,
// status, sort, dir, page, rows, open), so a list can be shared and Back
// works. The addresses the list wrote before keep their rows; the ones that
// need rewriting go through `movedAddress`.

export const DUE_OPTIONS = ["Overdue", "Today", "Later"] as const
export type Due = (typeof DUE_OPTIONS)[number]

/** Where a follow-up stands on the school's day; null with none planned. */
export function dueOf(followUpOn: string | null, today: string): Due | null {
  if (followUpOn === null) return null
  return followUpOn < today ? "Overdue" : followUpOn === today ? "Today" : "Later"
}

export type ApplicantRow = {
  id: string
  admissionNumber: string
  studentName: string
  className: LeadClass
  dayOrBoarding: DayOrBoarding
  gender: StudentGender | null
  // What the Status column says: the status, or how a closed applicant closed ("Declined and Archived").
  status: string
  leadStatus: LeadStatus
  closure: LeadClosure | null
  // A closed applicant stays on the list, its name faded.
  closed: { text: string; declined: boolean } | null
  // The day the application came in, in Tanzania, "YYYY-MM-DD".
  appliedOn: string
  // The newest first among applicants of the same day.
  createdAt: string
  // The agent's or Promo code it came with.
  referralCode: string | null
  importBatchId: string | null
  // The next step's title; null on a closed applicant.
  nextStep: string | null
  // The open follow-up's date, "YYYY-MM-DD"; null when none is planned.
  followUpOn: string | null
  // Where that date stands today in Tanzania, worked out on the server.
  due: Due | null
  // The next step and the follow-up could not be read, so the row says nothing of them.
  stepUnread: boolean
  assignee: { id: string; name: string } | null
  // What the side sheet marks beside the status: Initially declined, Returning family, Imported.
  tags: string[]
  // The Sibling follow-up count from Reports the row was read for.
  sibling: SiblingFollowUp | null
  // The parent or guardian; null without leads.export, and never read then. No WhatsApp of its own means the phone's.
  parent: string | null
  parentMobile: string | null
  whatsapp: string | null
}

// The Status column's options: every status but a closed one, then each way an applicant closes.
export const STATUS_OPTIONS = [...LEAD_STATUSES, "Inactive", "Archived", "Declined and Inactive", "Declined and Archived"] as const

// The Sibling follow-up lists Reports opens (#311), as the "Filtered by" line names them.
const FOLLOW_UP_LABELS: Record<SiblingFollowUp, string> = {
  fee_edit_needed: "Granted: fee edit needed",
  no_full: "Enrolled at 10%, no sibling Enrolled at full",
  not_known: "Previous school not known yet",
  missing: "Previous school missing",
  kept_ten: "Kept the 10% from the old family rule",
}

export type ColumnKey =
  | "applied"
  | "student"
  | "admission"
  | "class"
  | "boarding"
  | "gender"
  | "parent"
  | "parent_mobile"
  | "whatsapp"
  | "status"
  | "referral"
  | "next"
  | "followup"
  | "due"
  | "assignee"

// Parents' details are only for staff who may export contacts.
const contact = {
  permission: "leads.export",
  without: (row: ApplicantRow): ApplicantRow => ({ ...row, parent: null, parentMobile: null, whatsapp: null }),
} as const satisfies PageColumn<ApplicantRow>["needsToSee"]

// In the owner's order (#819). Each key is kept in the view cookie and in the
// record of an export (record_table_export), so it never changes. The params
// and codes are the ones the list's addresses used before, so `due` is still
// the follow-up's date and the Due column has its own.
export const APPLICANT_COLUMNS: readonly PageColumn<ApplicantRow, ColumnKey>[] = [
  { key: "applied", label: "Applied", type: "date", value: (row) => row.appliedOn, sortValue: (row) => row.createdAt, param: "date", sortParam: "applied" },
  { key: "student", label: "Student", noun: "students", type: "text", value: (row) => row.studentName, sortParam: "name", always: true },
  { key: "admission", label: "Admission Number", noun: "numbers", type: "text", value: (row) => row.admissionNumber, hidden: true },
  { key: "class", label: "Class", type: "class", value: (row) => row.className, options: LEAD_CLASSES },
  {
    key: "boarding",
    label: "Day or boarding",
    type: "choice",
    value: (row) => row.dayOrBoarding,
    options: DAY_OR_BOARDING,
    codes: { Day: "day", Boarding: "boarding" } satisfies Record<DayOrBoarding, string>,
    param: "db",
    sortParam: "boarding",
  },
  { key: "gender", label: "Gender", type: "choice", value: (row) => row.gender, options: STUDENT_GENDERS, noneLabel: "Not given", noneOption: "Not given", hidden: true },
  { key: "parent", label: "Parent", noun: "parents", type: "text", value: (row) => row.parent, noneLabel: "None", noneOption: "None", hidden: true, needsToSee: contact },
  {
    key: "parent_mobile",
    label: "Parent mobile",
    noun: "mobiles",
    type: "text",
    value: (row) => (row.parentMobile ? spacedPhone(row.parentMobile) : null),
    noneLabel: "None",
    noneOption: "None",
    param: "parent-mobile",
    hidden: true,
    needsToSee: contact,
  },
  {
    key: "whatsapp",
    label: "WhatsApp",
    noun: "numbers",
    type: "text",
    value: (row) => (row.whatsapp ? spacedPhone(row.whatsapp) : null),
    noneLabel: "Same as mobile",
    noneOption: "Same as mobile",
    hidden: true,
    needsToSee: contact,
  },
  {
    key: "status",
    label: "Status",
    type: "choice",
    value: (row) => row.status,
    options: STATUS_OPTIONS,
    codes: Object.fromEntries(STATUS_OPTIONS.map((status) => [status, status.toLowerCase().replaceAll(" ", "-")])),
    // `status` is the filter older links carry, which kept closed applicants under their old status (pageFilters).
    param: "state",
    sortParam: "status",
  },
  { key: "referral", label: "Referral", noun: "codes", type: "text", value: (row) => row.referralCode, noneLabel: "None", noneOption: "None" },
  { key: "next", label: "Next step", noun: "steps", type: "text", value: (row) => row.nextStep, noneLabel: "No next step", noneOption: "No next step" },
  { key: "followup", label: "Follow-up", type: "date", value: (row) => row.followUpOn, noneLabel: "None", param: "due", sortParam: "followup" },
  {
    key: "due",
    label: "Due",
    type: "choice",
    value: (row) => row.due,
    options: DUE_OPTIONS,
    codes: { Overdue: "overdue", Today: "today", Later: "later" } satisfies Record<Due, string>,
    noneLabel: "None",
    noneOption: "None",
    param: "due-is",
    optionWords: (options) => `Due: ${options.map((option) => option || "None").join(", ")}`,
  },
  { key: "assignee", label: "Assignee", noun: "staff", type: "text", value: (row) => row.assignee?.name ?? null, noneLabel: "Not assigned", noneOption: "Not assigned" },
]

/** The columns' names, by key, for the Activity log. */
export const APPLICANT_COLUMN_LABELS: Readonly<Record<string, string>> = Object.fromEntries(APPLICANT_COLUMNS.map(({ key, label }) => [key, label]))

const statusesIn = (value: string) => LEAD_STATUSES.filter((status) => value.split(",").includes(status.toLowerCase()))

/** The page as the standard table's shared parts take it (lib/table-page.ts, app/staff/_table). */
export const APPLICANTS_TABLE: TablePage<ApplicantRow, ColumnKey> = {
  key: "applicants",
  title: "Applicants",
  nouns: ["applicant", "applicants"],
  columns: APPLICANT_COLUMNS,
  matches: matchesNameOrAdmission,
  // The newest application first.
  order: (a, b) => (a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : a.createdAt < b.createdAt ? 1 : -1),
  yearly: true,
  pageFilters: [
    {
      // One import's applicants, from the Import sheet or Audit. Its file, day and person come from the database (import-name.ts).
      param: "import",
      read: (value) => (UUID.test(value) ? value.toLowerCase() : null),
      passes: (row, batch) => row.importBatchId === batch,
      words: () => "One import’s applicants",
    },
    {
      // A Sibling follow-up count from Reports. The rows are read for it.
      param: "sibling",
      read: (value) => ((SIBLING_FOLLOW_UPS as readonly string[]).includes(value) ? value : null),
      passes: (row, kind) => row.sibling === kind,
      words: (kind) => FOLLOW_UP_LABELS[kind as SiblingFollowUp],
    },
    {
      // The Status filter of older links: closed applicants stay under the status they closed from.
      param: "status",
      read: (value) => statusesIn(value).join(",").toLowerCase() || null,
      passes: (row, value) => statusesIn(value).includes(row.leadStatus),
      words: (value) => statusesIn(value).join(", "),
    },
  ],
}

// Someone who can't see the parents' columns keeps a view of their own, so on a shared computer it doesn't drop the other's.
const WITHOUT_CONTACTS: typeof APPLICANTS_TABLE = { ...APPLICANTS_TABLE, viewKey: "applicants-plain" }

/** The table for someone with these permissions, with the name their saved view goes by. */
export const applicantsTable = (permissions: readonly Permission[]) => (permissions.includes(contact.permission) ? APPLICANTS_TABLE : WITHOUT_CONTACTS)

/** The one import or Reports count a list shows: read whole, whatever years it spans. */
export const isLinkList = (own: TableState["own"]) => "import" in own || "sibling" in own

/**
 * Where edit mode keeps this list's changes in the tab: a year's, or a link's
 * list's own, whatever year box it shows, so opening one never drops or shows
 * the other's. The page works it out beside the rows.
 */
export function draftsKey(year: number, own: TableState["own"]): string {
  const link = (["import", "sibling"] as const).flatMap((param) => (param in own ? [`${param}=${own[param]}`] : []))
  return `drafts:applicants:${link.length > 0 ? link.join("&") : year}`
}

// The Sibling follow-up lists behind a payments.view count.
const FEE_FOLLOW_UPS: readonly SiblingFollowUp[] = ["kept_ten", "no_full", "fee_edit_needed"]

/** Whether a Sibling follow-up list may be read: the fee counts' lists need payments.view, as their counts do. */
export const maySeeSiblingList = (kind: SiblingFollowUp, permissions: readonly Permission[]) => !FEE_FOLLOW_UPS.includes(kind) || permissions.includes("payments.view")

// ---------- the address ----------

/** The Applicants address for a list; without a year, the page picks one (the current admission year, or the year a link names). */
export function applicantsHref(year: number | null, state: Partial<TableState> = {}, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const rest = tableQuery(APPLICANTS_TABLE, { ...EMPTY_TABLE, ...state }, remembered).toString()
  const query = [year === null ? "" : `year=${year}`, rest].filter(Boolean).join("&")
  return query ? `/staff/applicants?${query}` : "/staff/applicants"
}

const NOT_ASSIGNED = "none"

/**
 * The staff an older address filters by: it named them by id, joined by
 * commas, with "none" for not assigned. null when the address holds no such
 * filter; today's names each one by itself.
 */
export function oldAssignees(params: URLSearchParams): string[] | null {
  const [asked = "", ...more] = params.getAll("assignee")
  const parts = asked.split(",").filter(Boolean)
  return more.length === 0 && parts.length > 0 && parts.every((part) => part === NOT_ASSIGNED || UUID.test(part)) ? parts.map((part) => part.toLowerCase()) : null
}

/**
 * Where an address the list wrote before now lives, and one with a Reports
 * list the person may not see; null when it reads the same today. `names`
 * holds the names of the staff `oldAssignees` found; someone it leaves out is
 * assigned to no one the reader sees, and so kept no rows.
 */
export function movedAddress(params: URLSearchParams, permissions: readonly Permission[], names: ReadonlyMap<string, string>): string | null {
  const next = new URLSearchParams(params)
  const assignees = oldAssignees(params)
  if (assignees) {
    const values = new Set(assignees.flatMap((id) => (id === NOT_ASSIGNED ? [""] : (names.get(id) ?? []))))
    next.delete("assignee")
    for (const value of values) next.append("assignee", value)
    if (values.size === 0) next.set("assignee-none", "1")
  }
  const sibling = params.get("sibling") as SiblingFollowUp | null
  if (sibling && !maySeeSiblingList(sibling, permissions)) next.delete("sibling")
  if (next.toString() === params.toString()) return null
  return next.size > 0 ? `/staff/applicants?${next}` : "/staff/applicants"
}
