import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ staff: vi.fn(), record: vi.fn(), list: vi.fn(), custodians: vi.fn() }))
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/app/staff/session", () => ({ requireStaff: async () => mocks.staff() }))
vi.mock("@/lib/services/staff-auth", () => ({ getStaffUser: async () => ({ ok: true, data: mocks.staff() }) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: mocks.record }))
vi.mock("@/lib/services/enrollment-list", () => ({ listYearEnrollments: mocks.list, listYearCustodians: mocks.custodians }))

import { describeAuditEntries } from "@/app/staff/_audit-words/describe"
import { enrollmentsTable } from "@/app/staff/enrollments/board"
import { POST } from "@/app/staff/enrollments/export/route"
import { printEnrollments } from "@/app/staff/enrollments/file-actions"
import type { Permission } from "@/lib/permissions"
import type { EnrollmentListItem, EnrollmentMoney } from "@/lib/services/enrollment-list"
import { fullTableColumns, takenColumns } from "@/lib/table-out"

// Export and Print of the Enrollments table (#826): which columns each choice
// holds for whom, and what a request made by hand gets.

const lead = (n: number) => `1ead0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const MONEY: EnrollmentMoney = { enrolledBy: null, schoolFee: 2_000_000, discount: null, totalPaid: 300_000, balance: 1_700_000, next: { number: 1, due: "2026-01-31" } }

const student = (n: number, change: Partial<EnrollmentListItem>): EnrollmentListItem => ({
  leadId: lead(n),
  admissionNumber: `ADMSN-0000${n}`,
  studentName: "Asha Juma",
  className: "STD 1",
  dayOrBoarding: "Day",
  gender: null,
  stream: null,
  closure: null,
  imported: false,
  status: "Deposit",
  since: "2026-10-05",
  money: MONEY,
  ...change,
})

const STUDENTS = [
  student(1, {}),
  student(2, { studentName: "BAKARI OMARI", className: "FORM 1", stream: "Meru", status: "Enrolled", since: "2026-10-02", money: { enrolledBy: "fee_waived", schoolFee: 0, discount: { kind: "qualified_orphan", percent: 100 }, totalPaid: 0, balance: 0, next: null } }),
]
// As the database answers someone without payments.view.
const PLAIN = STUDENTS.map((each) => ({ ...each, status: each.status === "Enrolled" ? each.status : ("Holding a seat" as const), money: null }))

const PLAIN_COLUMNS = ["Status", "Since", "Student", "Admission Number", "Class", "Day or boarding", "Stream", "Gender"]
const MONEY_COLUMNS = ["Enrolled by", "School fee", "Discount", "Paid", "Balance", "Next instalment", "Due"]
const PLAIN_KEYS = ["status", "since", "student", "admission", "class", "boarding", "stream", "gender"]
const MONEY_KEYS = ["enrolled_by", "fee", "discount", "paid", "balance", "next", "due"]
const MONEY_WORDS = /First instalment|Deposit|waived|orphan|TZS|000000|31 Jan 2026|No fee|Enrolled by/
const SCOPES = ["current_view", "unfiltered", "full"] as const
const NOT_READ = "This could not be read. Reload the page and try again."

const signIn = (...permissions: Permission[]) => {
  mocks.staff.mockReturnValue({ name: "Test Manager", permissions: ["leads.view", "school.primary", "school.secondary", ...permissions] })
  mocks.list.mockResolvedValue({ ok: true, data: { hasSchedule: true, streams: ["Meru"], students: permissions.includes("payments.view") ? STUDENTS : PLAIN } })
}

type Ask = { scope?: string; output?: string; list?: string; columns?: string[]; year?: string }
const post = ({ scope = "current_view", output = "csv", list = "", columns = ["student", "status"], year = "2027" }: Ask = {}) => {
  const body = new URLSearchParams([["year", year], ["scope", scope], ["output", output], ["list", list], ...columns.map((key) => ["col", key])])
  return POST(new Request("https://staff.example/export", { method: "POST", body }) as never)
}
const print = ({ scope = "current_view", list = "", columns = ["student", "status"], year = "2027" }: Ask = {}) => printEnrollments({ year, scope, list, columns })
const linesOf = async (answer: Response) => (await answer.text()).replace("\ufeff", "").trim().split(/\r?\n/)
const recorded = () => mocks.record.mock.lastCall?.[1]

beforeEach(() => {
  mocks.record.mockReset().mockResolvedValue({ ok: true, data: null })
  mocks.list.mockReset()
  mocks.custodians.mockReset().mockImplementation(async (_: unknown, __: number, { phones }: { phones: boolean }) => ({
    ok: true,
    data: new Map([
      [lead(1), { name: "Mwanaidi Juma", ...(phones && { phone: "+255700000001" }) }],
      [lead(2), { name: null, ...(phones && { phone: null }) }],
    ]),
  }))
  signIn("payments.view", "leads.export")
})

describe("the columns of each choice", () => {
  it.each([
    { permissions: ["payments.view", "leads.export"], shown: [...PLAIN_KEYS, ...MONEY_KEYS], full: ["custodian", "custodian_phone"] },
    { permissions: ["payments.view"], shown: [...PLAIN_KEYS, ...MONEY_KEYS], full: ["custodian"] },
    { permissions: ["leads.export"], shown: PLAIN_KEYS, full: ["custodian", "custodian_phone"] },
    { permissions: [], shown: PLAIN_KEYS, full: ["custodian"] },
  ] as { permissions: Permission[]; shown: string[]; full: string[] }[])("with $permissions", ({ permissions, shown, full }) => {
    const table = enrollmentsTable({ money: permissions.includes("payments.view"), streams: [] })
    expect(takenColumns(table, permissions)).toEqual(shown)
    expect(fullTableColumns(table, permissions)).toEqual([...shown, ...full])
  })
})

describe("Full table", () => {
  it("adds the custodian and the phone, names in capitals, and says so on paper when there is none", async () => {
    const lines = await linesOf(await post({ scope: "full" }))
    expect(lines[0]).toBe([...PLAIN_COLUMNS, ...MONEY_COLUMNS, "Custodian", "Custodian phone"].join(","))
    // The mark before the phone keeps a spreadsheet from reading it as a sum.
    expect(lines[1]).toBe("Deposit,5 Oct 2026,ASHA JUMA,ADMSN-00001,STD 1,Day,,,,2000000,,300000,1700000,1st,31 Jan 2026,MWANAIDI JUMA,'+255 700 000 001")
    expect(recorded()).toEqual({ kind: "enrollments", columns: [...PLAIN_KEYS, ...MONEY_KEYS, "custodian", "custodian_phone"], rowCount: 2, output: "csv", enrollmentYear: 2027, scope: "full" })
    expect(mocks.custodians).toHaveBeenCalledTimes(1)

    const paper = await print({ scope: "full" })
    expect(paper).toMatchObject({
      ok: true,
      table: {
        title: "Enrollments · 2027",
        nouns: ["student", "students"],
        // The Student column, on every page when the table is too wide for one.
        repeat: 2,
        rows: [
          // An instalment long overdue is a plain date.
          ["Deposit", "5 Oct 2026", "ASHA JUMA", "ADMSN-00001", "STD 1", "Day", "Waiting for a stream", "Not given", "Not yet", "TZS 2,000,000", "None", "TZS 300,000", "TZS 1,700,000", "1st", "31 Jan 2026", "MWANAIDI JUMA", "+255 700 000 001"],
          ["Enrolled", "2 Oct 2026", "BAKARI OMARI", "ADMSN-00002", "FORM 1", "Day", "Meru", "Not given", "Fee waived", "TZS 0", "Qualified orphan 100%", "TZS 0", "TZS 0", "", "", "No custodian on file", ""],
        ],
      },
    })
  })

  it("has the custodian's name and no phone without leads.export, and never asks the database for one", async () => {
    signIn("payments.view")
    const answer = await post({ scope: "full" })
    const text = await answer.text()
    expect(text).toContain("MWANAIDI JUMA")
    expect(text).not.toMatch(/255|phone/i)
    expect(recorded().columns.at(-1)).toBe("custodian")
    expect(mocks.custodians.mock.lastCall?.[2]).toEqual({ phones: false })
    expect(JSON.stringify(await print({ scope: "full" }))).not.toMatch(/255|phone/i)
  })

  it("is nothing when a custodian could not be read, or a student left the list between the two reads", async () => {
    mocks.custodians.mockResolvedValueOnce({ ok: false, error: "unavailable" })
    expect((await post({ scope: "full" })).status).toBe(503)
    mocks.custodians.mockResolvedValueOnce({ ok: true, data: new Map([[lead(1), { name: "MWANAIDI JUMA" }]]) })
    expect((await post({ scope: "full" })).status).toBe(503)
    expect(mocks.record).not.toHaveBeenCalled()
  })
})

it("a CSV keeps a balance below zero a number, and marks a name that starts like a formula", async () => {
  const overpaid = student(1, { studentName: "=ASHA", money: { ...MONEY, totalPaid: 2_000_000, balance: -500_000, next: null } })
  mocks.list.mockResolvedValue({ ok: true, data: { hasSchedule: true, streams: [], students: [overpaid] } })
  expect((await linesOf(await post({ columns: ["student", "balance"] })))[1]).toBe("'=ASHA,-500000")
})

it("the other choices never hold the custodian, even asked for by name", async () => {
  for (const scope of ["current_view", "unfiltered"]) {
    expect((await linesOf(await post({ scope, columns: ["student", "class"] })))[0]).toBe("Student,Class")
    expect(recorded().columns).toEqual(["student", "class"])
  }
  expect(mocks.custodians).not.toHaveBeenCalled()
  mocks.record.mockClear()
  for (const scope of SCOPES)
    for (const columns of [["student", "custodian"], ["student", "custodian_phone"], ["custodian_phone"]]) {
      const refused = await post({ scope, columns })
      expect([refused.status, await refused.text()]).toEqual([400, NOT_READ])
      expect(await print({ scope, columns })).toEqual({ ok: false, message: NOT_READ })
    }
  expect(mocks.record).not.toHaveBeenCalled()
})

describe("without payments.view", () => {
  it.each(SCOPES)("%s holds no money, whatever the request filters or sorts by", async (scope) => {
    signIn()
    const plain = await (await post({ scope, columns: PLAIN_KEYS })).text()
    expect(plain.split("\r\n")[0]).toContain(PLAIN_COLUMNS.join(","))
    expect(plain).toContain("Holding a seat")
    expect(plain).not.toMatch(MONEY_WORDS)
    expect(recorded().columns.filter((key: string) => MONEY_KEYS.includes(key))).toEqual([])
    const paper = await print({ scope, columns: PLAIN_KEYS })
    expect(JSON.stringify(paper)).not.toMatch(MONEY_WORDS)
    for (const list of ["fee=0..1", "discount=None", "by=Fee+waived", "next=1st", "due=2026-01-01..2026-12-31", "status=Deposit", "sort=balance&dir=asc", "sort=paid&dir=desc", "sort=due&dir=desc"]) {
      expect([list, await (await post({ scope, columns: PLAIN_KEYS, list })).text()]).toEqual([list, plain])
      expect([list, await print({ scope, columns: PLAIN_KEYS, list })]).toEqual([list, paper])
    }
  })

  it.each(MONEY_KEYS)("a request naming %s is refused, and nothing is recorded", async (key) => {
    signIn("leads.export")
    for (const scope of SCOPES) {
      expect((await post({ scope, columns: ["student", key] })).status).toBe(400)
      expect(await print({ scope, columns: ["student", key] })).toEqual({ ok: false, message: NOT_READ })
    }
    expect(mocks.record).not.toHaveBeenCalled()
  })
})

describe("what leaves", () => {
  it("is named by the year, and Current view says its filters in words", async () => {
    const answer = await post({ list: "fee=1900000..3900000" })
    expect(answer.headers.get("Content-Disposition")).toBe('attachment; filename="enrollments-2027.csv"')
    expect(await linesOf(answer)).toEqual(["Student,Status", "ASHA JUMA,Deposit"])
    expect(await print({ list: "fee=1900000..3900000&class=STD+1", columns: ["student", "class", "fee"] })).toMatchObject({
      count: 1,
      table: { school: "Al-Rahmah Pre & Primary School", filters: ["STD 1", "School fee TZS 1,900,000 to TZS 3,900,000"] },
    })
  })

  it("filters by the year's own streams, and a made-up one means nothing", async () => {
    expect(await linesOf(await post({ list: "stream=Meru" }))).toEqual(["Student,Status", "BAKARI OMARI,Enrolled"])
    expect(await print({ list: "stream=Not+a+stream" })).toMatchObject({ count: 2, table: { filters: [] } })
  })

  it("is nothing for someone who can't open the page, for no year, or unrecorded", async () => {
    mocks.staff.mockReturnValue({ name: "Test Manager", permissions: ["leads.view", "payments.view", "leads.export"] })
    const closed = await post()
    expect([closed.status, await closed.text()]).toEqual([403, "Your role can’t see students."])
    expect(await print()).toEqual({ ok: false, message: "Your role can’t see students." })
    expect(mocks.list).not.toHaveBeenCalled()
    signIn("payments.view")
    mocks.list.mockClear()
    for (const year of ["", "20x7"]) expect((await post({ year })).status).toBe(400)
    expect(await printEnrollments(null as never)).toEqual({ ok: false, message: NOT_READ })
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.record).not.toHaveBeenCalled()
    for (const error of ["unavailable", "forbidden"]) {
      mocks.record.mockResolvedValue({ ok: false, error })
      const kept = await post()
      expect([kept.status, (await kept.text()).includes("ASHA")]).toEqual([error === "forbidden" ? 403 : 503, false])
      expect(await print()).toMatchObject({ ok: false })
    }
  })
})

it("Audit says what was taken in the page's own words", () => {
  const entry = (newValues: Record<string, unknown>) => ({ id: 1, at: "2026-12-28T08:00:00+00:00", area: "staff_admin" as const, table: "export_log", recordId: null, leadId: null, admissionNumber: null, action: "insert", oldValues: null, newValues, actor: "TEST MANAGER" })
  const [told] = describeAuditEntries([entry({ kind: "enrollments", output: "print", row_count: 2, columns: ["student", "enrolled_by", "custodian_phone"], filters: { scope: "full", enrollment_year: 2027 } })])
  expect(told.event).toBe("Printed 2 students")
  expect(told.record).toMatchObject({ title: "Print", subtitle: "Enrollments" })
  expect(told.link).toEqual({ label: "Open Enrollments", href: "/staff/enrollments" })
  const words = told.changes.map((line) => line.to).join(" | ")
  expect(words).toContain("Student, Enrolled by, Custodian phone")
  expect(words).toContain("Full table")
  // The count is left out for a manager who sees one school.
  expect(describeAuditEntries([entry({ kind: "enrollments", output: "xlsx" })])[0].event).toBe("Exported students")
})
