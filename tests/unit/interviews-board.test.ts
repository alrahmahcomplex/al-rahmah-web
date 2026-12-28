import { describe, expect, it } from "vitest"

import { boardQuery, INTERVIEW_COLUMNS, INTERVIEWS_TABLE, parseBoard, type BoardRow } from "@/app/staff/interviews/board"
import { searchTerms } from "@/lib/list-board"
import { isDefaultView, parseView, shownColumns, takesOneValue, writeView } from "@/lib/table-board"
import { passes, sortRows } from "@/lib/table-page"

// Interviews on the standard table (#798): every address the list wrote
// before opens the same rows. The expected S/Ns were read from the list's
// rules before the move.

const row = (serialNumber: number, change: Partial<BoardRow>): BoardRow => ({
  id: `00000000-0000-4000-8000-${String(serialNumber).padStart(12, "0")}`,
  leadId: `1ead0000-0000-4000-8000-${String(serialNumber).padStart(12, "0")}`,
  serialNumber,
  admissionNumber: `ADMSN-${String(140 + serialNumber).padStart(5, "0")}`,
  studentName: "ASHA JUMA",
  className: "KG 1",
  dayOrBoarding: "Day",
  gender: null,
  status: "Open",
  registeredOn: "2026-09-25",
  interviewedOn: null,
  result: null,
  score: null,
  feeStatus: "Not Paid",
  sentOn: null,
  readyToSend: false,
  closed: null,
  ...change,
})

const ROWS: BoardRow[] = [
  row(1, {
    studentName: "ÉLIA MOSHI",
    className: "STD 2",
    registeredOn: "2026-09-24",
    result: "Passed",
    score: 72.5,
    feeStatus: "Paid",
    sentOn: "2026-10-02",
    interviewedOn: "2026-10-01",
  }),
  row(2, {
    studentName: "ALLY KHALID",
    className: "KG 1",
    result: "Failed",
    score: 33,
    feeStatus: "Paid",
    interviewedOn: "2026-10-01",
  }),
  row(3, {
    studentName: "ZUHURA SAIDI",
    className: "STD 1",
    registeredOn: "2026-09-26",
    feeStatus: "Paid",
  }),
  row(4, {
    studentName: "BAKARI OMARI",
    className: "FORM 1",
    registeredOn: "2026-09-26",
    result: "Conditional",
    score: 50,
    feeStatus: "Paid",
    sentOn: "2026-10-05",
    interviewedOn: "2026-10-03",
  }),
  row(5, {
    studentName: "ASHA JUMA",
    className: "STD 2",
    result: "Passed",
    score: 50,
    feeStatus: "Paid",
    interviewedOn: "2026-10-03",
  }),
  row(6, {
    studentName: "KHALID NYONI",
    className: "KG 1",
    registeredOn: "2026-09-27",
  }),
]

const listed = (address: string) => {
  const state = parseBoard(new URLSearchParams(address))
  return sortRows(
    INTERVIEWS_TABLE,
    ROWS.filter((each) => passes(INTERVIEWS_TABLE, each, state, searchTerms(state.q))),
    state.sort,
  ).map((each) => each.serialNumber)
}

// Each old address, and the S/Ns it listed, in order.
const OLD_ADDRESSES: [string, number[]][] = [
  ["", [6, 5, 4, 3, 2, 1]],
  ["q=ali", []],
  ["q=145", [5]],
  ["q=4", [4]],
  ["date=2026-09-26", [4, 3]],
  ["date=2026-02-30", []],
  ["class=KG 1,STD 2", [6, 5, 2, 1]],
  ["class=STD 2,KG 1,Nope", [6, 5, 2, 1]],
  ["result=none", [6, 3]],
  ["result=passed,failed", [5, 2, 1]],
  ["result=none,conditional", [6, 4, 3]],
  ["fee=paid", [5, 4, 3, 2, 1]],
  ["fee=not-paid", [6]],
  ["fee=bogus", [6, 5, 4, 3, 2, 1]],
  ["sent=sent", [4, 1]],
  ["sent=not-sent", [6, 5, 3, 2]],
  ["sn=2", [2]],
  ["sn=2&sn=4", [4, 2]],
  ["sn-not=3", [6, 5, 4, 2, 1]],
  ["sn-none=1", []],
  ["student=ASHA JUMA", [5]],
  ["student-not=ASHA JUMA&student-not=ALLY KHALID", [6, 4, 3, 1]],
  ["score=50", [5, 4]],
  ["score=50&score=72.5", [5, 4, 1]],
  ["score-none=1", []],
  ["score-not=50", [6, 3, 2, 1]],
  ["sort=sn&dir=asc", [1, 2, 3, 4, 5, 6]],
  ["sort=registered&dir=desc", [6, 4, 3, 5, 2, 1]],
  ["sort=name&dir=asc", [2, 5, 4, 1, 6, 3]],
  ["sort=name&dir=desc", [3, 6, 1, 4, 5, 2]],
  ["sort=class&dir=asc", [6, 2, 3, 5, 1, 4]],
  ["sort=result&dir=asc", [5, 1, 4, 2, 6, 3]],
  ["sort=result&dir=desc", [2, 4, 5, 1, 6, 3]],
  ["sort=score&dir=desc", [1, 5, 4, 2, 6, 3]],
  ["sort=fee&dir=asc", [5, 4, 3, 2, 1, 6]],
  ["sort=sent&dir=desc", [4, 1, 6, 5, 3, 2]],
  ["sort=bogus&dir=asc", [6, 5, 4, 3, 2, 1]],
  ["sort=sn&dir=up", [6, 5, 4, 3, 2, 1]],
  ["class=KG 1,STD 2&result=passed,failed&fee=paid&sort=score&dir=asc", [2, 5, 1]],
  ["date=2026-09-25&q=asha&sort=name&dir=desc", [5]],
]

describe("Interviews addresses from before the standard table", () => {
  it.each(OLD_ADDRESSES)("%s lists the same rows", (address, serialNumbers) => {
    expect(listed(address)).toEqual(serialNumbers)
  })

  it("reads date=D as Registered from D to D", () => {
    expect(parseBoard(new URLSearchParams("date=2026-09-26")).filters).toEqual({
      registered: { range: { from: "2026-09-26", to: "2026-09-26" } },
    })
  })

  it("keeps the page, rows per page, open sheet and search", () => {
    const state = parseBoard(new URLSearchParams("q=asha&page=2&rows=25&open=00000000-0000-4000-8000-000000000003"))
    expect([state.q, state.page, state.rows, state.open]).toEqual(["asha", 2, 25, "00000000-0000-4000-8000-000000000003"])
  })

  it("writes an address that reads back as the same list", () => {
    for (const [address, serialNumbers] of OLD_ADDRESSES) {
      expect(listed(boardQuery(parseBoard(new URLSearchParams(address))).toString())).toEqual(serialNumbers)
    }
  })
})

describe("Interviews view", () => {
  it("hides Registered, Admission Number, Status and Gender at first", () => {
    const view = parseView(undefined, INTERVIEW_COLUMNS)
    expect([...view.hidden].sort()).toEqual(["admission", "gender", "registered", "status"])
    expect(isDefaultView(view, INTERVIEW_COLUMNS)).toBe(true)
  })

  it("never hides Student", () => {
    const view = parseView("-student", INTERVIEW_COLUMNS)
    expect(view.hidden.has("student")).toBe(false)
    expect(writeView({ ...view, hidden: new Set(["student", ...view.hidden]) }, INTERVIEW_COLUMNS)).toBeNull()
  })

  it("takes one value for Gender, Day or boarding, Interview fee and Result sent", () => {
    expect(INTERVIEW_COLUMNS.filter(takesOneValue).map((column) => column.key)).toEqual(["gender", "boarding", "fee", "sent"])
  })

  it("shows a hidden column for the visit when the address filters or sorts on it", () => {
    const { hidden } = parseView(undefined, INTERVIEW_COLUMNS)
    const filtered = parseBoard(new URLSearchParams("date=2026-09-26"))
    expect(shownColumns(INTERVIEW_COLUMNS, hidden, filtered)).toContain("registered")
    const sorted = parseBoard(new URLSearchParams("sort=registered&dir=asc"))
    expect(shownColumns(INTERVIEW_COLUMNS, hidden, sorted)).toContain("registered")
    expect(shownColumns(INTERVIEW_COLUMNS, hidden, parseBoard(new URLSearchParams("")))).not.toContain("registered")
  })
})
