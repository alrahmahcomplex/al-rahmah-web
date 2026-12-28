import { describe, expect, it } from "vitest"

import { AUDIT_COLUMNS, auditHref, auditTerms, auditWindow, currentAddress, EMPTY_AUDIT_BOARD, parseAuditBoard, passes, recordAsked, sortRows, windowKey, type AuditBoardRow } from "@/app/staff/audit/board"
import { chunkHref, readChunkAsk } from "@/app/staff/audit/chunk-address"
import { entryLink } from "@/app/staff/audit/entry-link"
import { describeAuditEntries } from "@/app/staff/_audit-words"
import { navFor, STAFF_NAV } from "@/app/staff/navigation"
import type { Permission } from "@/lib/permissions"
import { shownColumns } from "@/lib/table-board"

const TODAY = "2026-12-28"
const LEAD = "1ead0000-0000-4000-8000-000000000001"

const row = (id: number, change: Partial<AuditBoardRow> = {}): AuditBoardRow => ({
  id,
  at: `2026-12-28T0${id}:00:00+00:00`,
  day: "2026-12-28",
  when: "",
  actor: "TEST MANAGER",
  event: "Edited the applicant",
  area: "Applicants",
  record: "ASHA JUMA",
  caption: "ADMSN-00142",
  admissionNumber: "ADMSN-00142",
  ...change,
})

const board = (query: string) => parseAuditBoard(new URLSearchParams(query))
const found = (query: string, rows: AuditBoardRow[]) => {
  const state = board(query)
  return sortRows(rows.filter((each) => passes(each, state, auditTerms(state.q))), state.sort).map((each) => each.id)
}

describe("which entries the Audit page loads", () => {
  it.each([
    ["nothing asked: the last 90 days, today included", "", "2026-09-30.."],
    ["days inside them are narrowed in the browser", "date=2026-12-01..2026-12-05", "2026-09-30.."],
    ["the first of the 90 days is inside", "date=2026-09-30", "2026-09-30.."],
    ["an earlier start loads exactly those days", "date=2026-08-01..2026-08-31", "2026-08-01..2026-08-31"],
    ["an earlier start with no end", "date=2026-08-01..", "2026-08-01.."],
    ["no start: everything up to the end", "date=..2026-10-31", "..2026-10-31"],
    ["a start only, inside", "date=2026-12-20..", "2026-09-30.."],
    ["a full Admission Number loads its whole history", "q=admsn-00142&date=2026-12-01", "ADMSN-00142"],
    ["a record id does too", `q=${LEAD}`, LEAD],
    ["part of a number doesn't", "q=ADMSN-001", "2026-09-30.."],
  ])("%s", (_, query, key) => {
    expect(windowKey(auditWindow(board(query), TODAY))).toBe(key)
  })

  it("asks the server for the same window it names", () => {
    const window = auditWindow(board("date=2026-08-01..2026-08-31"), TODAY)
    const before = { at: "2026-08-20T10:00:00.123456+00:00", id: 77 }
    expect(readChunkAsk(new URL(chunkHref(window, before), "https://x.test").searchParams)).toEqual({ from: "2026-08-01", to: "2026-08-31", before })
    expect(readChunkAsk(new URL(chunkHref({ record: "ADMSN-00142" }, null), "https://x.test").searchParams)).toEqual({ record: "ADMSN-00142" })
  })

  it.each(["from=yesterday", "record=ASHA", "at=2026-08-20T10:00:00Z", "at=now&id=1", "at=2026-08-20T10:00:00Z&id=x"])("refuses an address it can't read: %s", (query) => {
    expect(readChunkAsk(new URLSearchParams(query))).toBeNull()
  })
})

describe("the Audit list", () => {
  const rows = [
    row(1),
    row(2, { record: "ALLY KHALID", caption: "SAL-014", admissionNumber: null, area: "Staff administration", actor: "TEST ADMISSIONS" }),
    row(3, { record: "BAKARI OMARI", caption: "ADMSN-00200", admissionNumber: "ADMSN-00200", event: "Recorded a payment", area: "Payments", day: "2026-12-20", at: "2026-12-20T08:00:00+00:00" }),
  ]

  it.each([
    ["newest first", "", [2, 1, 3]],
    ["a name by the start of its words", "q=kha", [2]],
    ["not the middle of a word", "q=hali", []],
    ["an agent's code", "q=sal-014", [2]],
    ["the start of an Admission Number", "q=142", [1]],
    ["one area", "area=payment", [3]],
    ["one person", "actor=TEST+ADMISSIONS", [2]],
    ["one day", "date=2026-12-20", [3]],
    ["by event, A to Z, ties newest first", "sort=event&dir=asc", [2, 1, 3]],
    ["oldest first", "sort=date&dir=asc", [3, 1, 2]],
  ])("finds and orders entries: %s", (_, query, ids) => {
    expect(found(query, rows)).toEqual(ids)
  })

  it("shows every entry of the record a search names", () => {
    // A parent's entry carries no Admission Number, but the server found it for the student.
    expect(found("q=ADMSN-00142", [row(1), row(2, { record: "MWANAHAWA SAIDI", caption: "Parent or guardian", admissionNumber: null })])).toEqual([2, 1])
    expect(recordAsked(" ADMSN-00142 ")).toBe("ADMSN-00142")
  })

  it("starts with the Admission Number hidden and 25 rows", () => {
    expect(shownColumns(AUDIT_COLUMNS, new Set(AUDIT_COLUMNS.filter((column) => column.hidden).map((column) => column.key)), { filters: {}, sort: null })).toEqual(["date", "event", "actor", "area", "record"])
    expect(EMPTY_AUDIT_BOARD.rows).toBe(25)
  })

  it("keeps the list in the address", () => {
    const href = "/staff/audit?q=asha&date=2026-12-01..2026-12-05&area=lead&sort=date&dir=asc&page=2&rows=50&open=12"
    expect(auditHref(board(href.split("?")[1]))).toBe(href)
  })
})

describe("a link saved before the standard table", () => {
  const STAFF = "5aff0000-0000-4000-8000-000000000001"
  const now = (query: string) => currentAddress(new URLSearchParams(query), (id) => (id === STAFF ? "TEST ADMISSIONS" : undefined))

  it.each([
    ["an Admission Number becomes the search", "record=admsn-90001", "q=ADMSN-90001&rows=25"],
    ["a record id does too", `record=${LEAD}`, `q=${LEAD}&rows=25`],
    ["days become the Date filter, from its first page", "from=2026-08-01&to=2026-08-31&page=4", "date=2026-08-01..2026-08-31&rows=25"],
    ["one end stays open", "to=2026-08-31&area=payment", "date=..2026-08-31&area=payment&rows=25"],
    ["a staff id becomes their name", `actor=${STAFF}`, "actor=TEST+ADMISSIONS&rows=25"],
    ["a system actor becomes its label", "actor=public_form", "actor=Admission+form&rows=25"],
    ["someone it can't name, and a day it can't read, narrow nothing", `actor=${LEAD}&from=yesterday`, "rows=25"],
  ])("%s", (_, old, query) => {
    expect(now(old)).toBe(`/staff/audit?${query}`)
    // Once sent on, it isn't sent on again.
    expect(now(query)).toBeNull()
  })

  it.each(["", "q=asha&date=2026-12-01&page=2", "actor=TEST+ADMISSIONS&record=ASHA+JUMA", "record=ADMSN-12345&record=ASHA+JUMA&rows=25"])("leaves a current one alone: %s", (query) => {
    expect(now(query)).toBeNull()
  })
})

describe("an export's or import's entry", () => {
  it.each([
    ["an export with its count", "export_log", { kind: "students", output: "csv", row_count: 1 }, "Exported 1 student"],
    ["an export without it, for someone who sees one school", "export_log", { kind: "interviews", output: "print" }, "Printed interviews"],
    ["an export of Promo codes", "export_log", { kind: "promo_codes", output: "pdf", row_count: 2 }, "Exported 2 Promo codes"],
    ["one of Promo codes without its count, for someone who sees one school", "export_log", { kind: "promo_codes", output: "xlsx" }, "Exported Promo codes"],
    ["an export of Marketing Agents", "export_log", { kind: "agents", output: "csv", row_count: 2 }, "Exported 2 agents"],
    ["an export of the Applicants table", "export_log", { kind: "applicants", output: "print", row_count: 1 }, "Printed 1 applicant"],
    ["an import with its count", "import_batches", { kind: "agents", file_name: "agents.csv", row_count: 2 }, "Imported 2 agents from agents.csv"],
    ["an import without it", "import_batches", { kind: "current_students", file_name: "students.csv" }, "Imported students from students.csv"],
  ])("%s", (_, table, newValues, event) => {
    const entry = { id: 1, at: "2026-12-28T08:00:00+00:00", area: "staff_admin" as const, table, recordId: null, leadId: null, admissionNumber: null, action: "insert", oldValues: null, newValues, actor: "TEST MANAGER" }
    expect(describeAuditEntries([entry])[0].event).toBe(event)
  })

  it("names the Promo codes columns as the page does, and links to the page", () => {
    const newValues = { kind: "promo_codes", output: "print", columns: ["code", "discount", "fee", "last_day"] }
    const entry = { id: 1, at: "2026-12-28T08:00:00+00:00", area: "staff_admin" as const, table: "export_log", recordId: null, leadId: null, admissionNumber: null, action: "insert", oldValues: null, newValues, actor: "TEST MANAGER" }
    const [told] = describeAuditEntries([entry])
    expect(told.record).toMatchObject({ title: "Print", subtitle: "Promo codes" })
    expect(told.link).toEqual({ label: "Open Promo codes", href: "/staff/promo-codes" })
    expect(told.changes.map((line) => line.to)).toContain("Code, Interview discount, Fee after discount, Last day")
  })
})

describe("an export of the Applicants table", () => {
  it("names its columns as the page does and links to it, and Export full data keeps its own words", () => {
    const told = (newValues: Record<string, unknown>) =>
      describeAuditEntries([{ id: 1, at: "2026-12-28T08:00:00+00:00", area: "staff_admin" as const, table: "export_log", recordId: null, leadId: null, admissionNumber: null, action: "insert", oldValues: null, newValues, actor: "TEST MANAGER" }])[0]
    const table = told({ kind: "applicants", output: "xlsx", columns: ["applied", "parent_mobile", "followup", "due"] })
    expect(table).toMatchObject({ record: { title: "Export", subtitle: "Applicants" }, link: { label: "Open Applicants", href: "/staff/applicants" } })
    expect(table.changes.map((line) => line.to)).toContain("Applied, Parent mobile, Follow-up, Due")
    expect(told({ kind: "students", output: "csv", columns: ["guardian_name"] })).toMatchObject({ record: { title: "Export", subtitle: "Students" } })
  })
})

describe("who gets the Audit page", () => {
  const hrefs = (permissions: Permission[], managesStaff: boolean) => navFor(permissions, STAFF_NAV, { managesStaff }).map((entry) => entry.href)

  it("shows in the sidebar to a role that manages another, and to no one else", () => {
    expect(hrefs([], true)).toContain("/staff/audit")
    expect(hrefs(["leads.view", "payments.view"], false)).not.toContain("/staff/audit")
  })

  const manager = { permissions: ["leads.view"] as Permission[], superAdmin: false, managedRoleIds: ["r"] }
  const superAdmin = { permissions: ["audit.view"] as Permission[], superAdmin: true, managedRoleIds: [] }
  const link = (href: string) => ({ label: "Open", href })

  it("leads a manager to the application, not its History, and to no page they can't open", () => {
    const history = `/staff/applicants/${LEAD}/history`
    expect(entryLink(link(history), superAdmin)?.href).toBe(history)
    expect(entryLink(link(history), manager)?.href).toBe(`/staff/applicants/${LEAD}`)
    expect(entryLink(link("/staff/roles?role=r"), manager)?.href).toBe("/staff/roles?role=r")
    expect(entryLink(link("/staff/fees/2027"), manager)).toBeNull()
  })
})
