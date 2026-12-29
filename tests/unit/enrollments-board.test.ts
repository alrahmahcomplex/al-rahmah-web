import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { seenRows } from "@/app/staff/_table/seen-rows"
import { boardRows, enrollmentsHref, enrollmentsTable, nextIsOverdue, parseEnrollments, type BoardRow } from "@/app/staff/enrollments/board"
import { enrollmentsBackHref, recordFromEnrollments } from "@/app/staff/enrollments/record-link"
import { interviewsBackHref } from "@/app/staff/interviews/record-link"
import { searchTerms } from "@/lib/list-board"
import type { EnrollmentListItem, EnrollmentMoney } from "@/lib/services/enrollment-list"
import { defaultView, parseView, takesOneValue, writeView } from "@/lib/table-board"
import { EMPTY_TABLE, filtersOnWords, parseTableState, passes, seenTable, sortRows, tableQuery } from "@/lib/table-page"

// The Enrollments list's rules (#825): the two sets of columns, the order,
// the filters' words and the way back from the record.

const MONEY: EnrollmentMoney = { enrolledBy: null, schoolFee: 2_000_000, discount: null, totalPaid: 300_000, balance: 1_700_000, next: { number: 1, due: "2026-11-01" } }

const student = (n: number, change: Partial<EnrollmentListItem>): EnrollmentListItem => ({
  leadId: `1ead0000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  admissionNumber: `ADMSN-${String(100 + n)}00`,
  studentName: "ASHA JUMA",
  className: "STD 1",
  dayOrBoarding: "Day",
  gender: null,
  stream: null,
  closure: null,
  imported: false,
  status: "Deposit",
  since: "2026-09-25",
  money: MONEY,
  ...change,
})

const ROWS = boardRows([
  student(1, { studentName: "ZUHURA SAIDI", stream: "Meru, Upper" }),
  student(2, { studentName: "ALLY KHALID", status: "Enrolled", since: "2026-10-02", stream: "none", money: { enrolledBy: "fee_waived", schoolFee: 0, discount: { kind: "qualified_orphan", percent: 100 }, totalPaid: 0, balance: 0, next: null } }),
  student(3, { studentName: "BAKARI OMARI" }),
])
const STREAMS = ["Meru, Upper", "none", "STD 1"]
const withMoney = enrollmentsTable({ money: true, streams: STREAMS })
const plain = enrollmentsTable({ money: false, streams: STREAMS })
const names = (rows: readonly BoardRow[]) => rows.map((row) => row.studentName.split(" ")[0])

describe("the columns", () => {
  it("are all there with payments.view, in the ticket's order", () => {
    expect(seenTable(withMoney, ["leads.view", "payments.view"]).columns.map((column) => column.label)).toEqual([
      "Status", "Since", "Student", "Admission Number", "Class", "Day or boarding", "Stream", "Gender", "Enrolled by", "School fee", "Discount", "Paid", "Balance", "Next instalment", "Due",
    ])
  })

  it("leave the money out without payments.view, and Status names no Seat priority", () => {
    const seen = seenTable(plain, ["leads.view"])
    expect(seen.columns.map((column) => column.label)).toEqual(["Status", "Since", "Student", "Admission Number", "Class", "Day or boarding", "Stream", "Gender"])
    expect(seen.columns[0].options).toEqual(["Enrolled", "Holding a seat"])
    // Even a table made with the money loses it when the person can't see payments.
    expect(seenTable(withMoney, ["leads.view"]).columns).toHaveLength(8)
  })

  it("keep each person's saved view apart from the other set's", () => {
    expect([withMoney.viewKey, plain.viewKey]).toEqual(["enrollments", "enrollments-plain"])
  })

  it("shown or hidden in Change view stay so when the page is opened again", () => {
    const { columns } = withMoney
    const start = defaultView(columns)
    const turned = new Set(columns.filter((column) => !column.always && !start.hidden.has(column.key)).map((column) => column.key))
    expect(parseView(writeView({ ...start, hidden: turned }, columns) ?? undefined, columns).hidden).toEqual(turned)
  })
})

it("a name typed in small letters reads in capitals", () => {
  expect(boardRows([student(4, { studentName: "Rukia Maandalizi" })])[0].studentName).toBe("RUKIA MAANDALIZI")
})

it("an instalment is overdue from the day after its due date", () => {
  expect(["2026-10-31", "2026-11-01", "2026-11-02"].map((today) => nextIsOverdue(ROWS[0], today))).toEqual([false, false, true])
  expect(nextIsOverdue({ money: null }, "2026-11-02")).toBe(false)
})

it("rows for someone without payments.view hold no money", () => {
  expect(seenRows(withMoney, { permissions: ["leads.view"] }, ROWS).every((row) => row.money === null)).toBe(true)
  expect(seenRows(withMoney, { permissions: ["leads.view", "payments.view"] }, ROWS)[0].money).toEqual(MONEY)
})

it("the newest Since comes first, and the same day keeps the server's order", () => {
  expect(names(sortRows(withMoney, ROWS, null))).toEqual(["ALLY", "ZUHURA", "BAKARI"])
})

it("the search reads the name and the Admission Number only", () => {
  const found = (q: string) => names(ROWS.filter((row) => passes(withMoney, row, EMPTY_TABLE, searchTerms(q))))
  expect(found("bak")).toEqual(["BAKARI"])
  expect(found("10100")).toEqual(["ZUHURA"])
  expect(found("300000")).toEqual([])
  expect(found("waived")).toEqual([])
})

describe("the filters", () => {
  const words = (query: string) => {
    const state = parseTableState(withMoney, new URLSearchParams(query))
    const keys = withMoney.columns.map((column) => column.key)
    return filtersOnWords(withMoney, keys, ROWS, state, [])
  }

  it("say what they are, amounts in shillings", () => {
    expect(words("fee=1900000..3900000")).toEqual(["School fee TZS 1,900,000 to TZS 3,900,000"])
    expect(words("next=1st,3rd")).toEqual(["Next instalment: 1st, 3rd"])
    expect(words("by=Payment,none")).toEqual(["Enrolled by: Payment, Not yet"])
    expect(words("stream=STD 1,none")).toEqual(["Stream: STD 1, Waiting for a stream"])
  })

  it("keep a stream whose name holds a comma, or is the word for no stream, through the address", () => {
    const state = { ...EMPTY_TABLE, filters: { stream: { options: ["Meru, Upper", "none"] } } }
    const query = tableQuery(withMoney, state).toString()
    const back = parseTableState(withMoney, new URLSearchParams(query))
    expect(back.filters.stream).toEqual({ options: ["Meru, Upper", "none"] })
    expect(names(ROWS.filter((row) => passes(withMoney, row, back, [])))).toEqual(["ZUHURA", "ALLY"])
    // Read again without the year's streams, as the record's Back does.
    expect(parseEnrollments(new URLSearchParams(query), true).state.filters.stream).toEqual({ options: ["Meru, Upper", "none"] })
  })

  it("take two streams and no stream together, and keep them through a reload", () => {
    const table = enrollmentsTable({ money: true, streams: ["A", "B"] })
    const one = (key: string) => takesOneValue(table.columns.find((column) => column.key === key)!)
    expect([one("stream"), one("boarding")]).toEqual([false, true])
    const filters = { stream: { options: ["", "A", "B"] } }
    const query = tableQuery(table, { ...EMPTY_TABLE, filters }).toString()
    expect(parseTableState(table, new URLSearchParams(query)).filters).toEqual(filters)
  })

  it("on money in a shared address do nothing for someone without payments.view", () => {
    const state = parseTableState(seenTable(plain, ["leads.view"]), new URLSearchParams("fee=0..1&discount=None&by=Payment&next=1st&sort=balance&dir=asc&status=Deposit"))
    expect(state.filters).toEqual({})
    expect(state.sort).toBeNull()
  })
})

describe("the record's way back", () => {
  const from = (href: string) => new URL(href, "http://x").searchParams.get("from")!

  it("leads to the same list", () => {
    const list = enrollmentsHref(withMoney, 2027, { ...EMPTY_TABLE, q: "ally", filters: { stream: { options: ["Meru, Upper"] } }, open: ROWS[0].id }, null)
    const back = enrollmentsBackHref(from(recordFromEnrollments(ROWS[0].leadId, list)), true)!
    expect(back).toMatch(/^\/staff\/enrollments\?year=2027&/)
    const params = new URL(back, "http://x").searchParams
    expect(params.get("q")).toBe("ally")
    expect(params.get("open")).toBeNull()
    expect(parseEnrollments(params, true).state.filters).toEqual({ stream: { options: ["Meru, Upper"] } })
  })

  it("is Enrollments' alone, and drops a money filter the person can't see", () => {
    expect(enrollmentsBackHref("year=2027", true)).toBeNull()
    expect(enrollmentsBackHref("applicants:year=2027", true)).toBeNull()
    expect(interviewsBackHref("enrollments:year=2027")).toBeNull()
    expect(enrollmentsBackHref("enrollments:https://example.test", true)).toBe("/staff/enrollments")
    expect(enrollmentsBackHref("enrollments:year=2027&fee=0..1&q=a", false)).toBe("/staff/enrollments?year=2027&q=a")
  })
})
