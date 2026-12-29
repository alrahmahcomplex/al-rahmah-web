import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { IMPORT_LIMITS, type ImportRows } from "@/app/staff/_table/import-plan"
import { boardRows, enrollmentsTable, type BoardRow } from "@/app/staff/enrollments/board"
import { IMPORT_COLUMNS, planImport, templateSheet } from "@/app/staff/enrollments/import-plan"
import type { RowDrafts } from "@/components/kit"
import { readWorkbookFile } from "@/lib/import/excel"
import type { EnrollmentListItem } from "@/lib/services/enrollment-list"
import type { School } from "@/lib/services/no-access"
import type { FileCell, TableSheet } from "@/lib/table-file"
import { fullTableColumns, tableSheet } from "@/lib/table-out"
import { EMPTY_TABLE } from "@/lib/table-page"
import { sheetCsv, sheetXlsx } from "@/lib/table-sheet"

// Import on the Enrollments table (#828, prototype v6): what a file changes,
// and why a row of it is left out.

const student = (n: number, more: Partial<EnrollmentListItem> = {}): EnrollmentListItem => ({
  leadId: `1ead0000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  admissionNumber: `ADMSN-${String(n).padStart(5, "0")}`,
  studentName: `Sample ${n}`,
  className: "STD 3",
  dayOrBoarding: "Day",
  gender: "Girl",
  stream: null,
  closure: null,
  imported: false,
  status: "Enrolled",
  since: "2026-10-01",
  money: { enrolledBy: "payment", schoolFee: 2_000_000, discount: null, totalPaid: 2_000_000, balance: 0, next: null },
  ...more,
})
const ROWS: BoardRow[] = boardRows([student(1), student(2, { className: "FORM 1", gender: null }), student(3, { dayOrBoarding: "Boarding", stream: "A" })]).map((row) => ({
  ...row,
  custodian: { name: "Sample Parent", phone: "+255712345678" },
}))

type With = { drafts?: Record<string, RowDrafts>; sees?: School[] }
const plan = (records: ImportRows, { drafts = {}, sees = ["primary", "secondary"] }: With = {}) => planImport(records, { rows: ROWS, drafts: (id) => drafts[id], sees })
const file = (...cells: Record<string, string>[]): ImportRows =>
  cells.map((given, index) => ({ sheetRow: index + 2, cells: Object.fromEntries(IMPORT_COLUMNS.map(({ key }) => [key, given[key] ?? ""])) }))

/** The Full table file of someone who may take everything out. */
function exported(): TableSheet {
  const table = enrollmentsTable({ money: true, streams: ["A"] })
  const permissions = ["payments.view", "leads.export"] as const
  return tableSheet(table, { scope: "full", year: 2027, state: EMPTY_TABLE, columns: fullTableColumns(table, permissions) }, ROWS)
}
function changeCell(sheet: TableSheet, number: string, column: string, to: FileCell) {
  sheet.rows.find((row) => row.includes(number))![sheet.columns.indexOf(column)] = to
}
const KINDS = { CSV: async (sheet: TableSheet) => new TextEncoder().encode(sheetCsv(sheet)), Excel: sheetXlsx }
async function readBack(bytes: Uint8Array) {
  const read = await readWorkbookFile(bytes, IMPORT_COLUMNS, IMPORT_LIMITS)
  if (!read.ok) throw new Error(JSON.stringify(read.error))
  return read.data.rows
}

describe.each(["CSV", "Excel"] as const)("a file exported from the page as %s", (kind) => {
  it("changes nothing as it is, and names the columns that can't be changed here", async () => {
    const back = plan(await readBack(await KINDS[kind](exported())))
    expect(back).toMatchObject({ changes: [], rows: 0, refused: [] })
    expect(back.locked).toEqual(["Status", "Since", "Stream", "Enrolled by", "School fee", "Paid", "Balance", "Custodian", "Custodian phone"])
  })

  it("gives exactly two changes with two cells changed", async () => {
    const sheet = exported()
    changeCell(sheet, "ADMSN-00001", "Class", "STD 4")
    changeCell(sheet, "ADMSN-00002", "Gender", "Boy")
    // Columns left alone, whatever they say.
    changeCell(sheet, "ADMSN-00003", "Paid", 9)
    changeCell(sheet, "ADMSN-00003", "Stream", "B")
    const { changes, rows, refused } = plan(await readBack(await KINDS[kind](sheet)))
    expect(changes).toHaveLength(2)
    expect(changes).toEqual(
      expect.arrayContaining([
        { id: ROWS[0].id, key: "class", from: "STD 3", to: "STD 4" },
        { id: ROWS[1].id, key: "gender", from: null, to: "Boy" },
      ]),
    )
    expect([rows, refused]).toEqual([2, []])
  })
})

describe("what a file's row changes", () => {
  it("is found by an Admission Number in small letters or with spaces, and an empty or equal cell changes nothing", () => {
    const { changes, refused } = plan(file({ admission: " admsn-00001 ", class: "std  4", boarding: "day" }, { admission: "ADMSN - 00002", gender: "Not given" }, { admission: "ADMSN-00003", boarding: "Day" }))
    expect(changes).toEqual([
      { id: ROWS[0].id, key: "class", from: "STD 3", to: "STD 4" },
      { id: ROWS[2].id, key: "boarding", from: "Boarding", to: "Day" },
    ])
    expect(refused).toEqual([])
  })

  it("is compared with a change that already waits, and starts from the saved value", () => {
    const drafts = { [ROWS[0].id]: { class: { from: "STD 3", to: "STD 4" } } }
    expect(plan(file({ admission: "ADMSN-00001", class: "STD 4" }), { drafts }).changes).toEqual([])
    expect(plan(file({ admission: "ADMSN-00001", class: "STD 3" }), { drafts }).changes).toEqual([{ id: ROWS[0].id, key: "class", from: "STD 3", to: "STD 3" }])
  })

  it("never renames a student, and names the Student column when it says another name", () => {
    expect(plan(file({ admission: "ADMSN-00001", student: "sample 1" })).locked).toEqual([])
    expect(plan(file({ admission: "ADMSN-00001", student: "Someone Else" }))).toMatchObject({ changes: [], locked: ["Student"] })
  })
})

describe("a row left out", () => {
  it("says why, whole, and the good rows still go in", () => {
    const { changes, refused } = plan(
      file(
        { student: "SAMPLE 1", class: "STD 4" },
        { admission: "ADMSN-99999", class: "STD 4" },
        { admission: "ADMSN-00001", gender: "Boy", class: "STD 9" },
        { admission: "admsn-00001", class: "STD 4" },
        { admission: "ADMSN-00002", boarding: "Weekly" },
        { admission: "ADMSN-00003", gender: "Boy" },
      ),
    )
    expect(changes).toEqual([{ id: ROWS[2].id, key: "gender", from: "Girl", to: "Boy" }])
    expect(refused).toEqual([
      { row: 2, why: "No Admission Number." },
      { row: 3, why: "No student with Admission Number ADMSN-99999 in this year." },
      { row: 4, why: "Class can’t be “STD 9”." },
      { row: 5, why: "The same student as row 4." },
      { row: 6, why: "Day or boarding can’t be “Weekly”." },
    ])
  })

  it("is one with a class of a school the person can't see", () => {
    expect(plan(file({ admission: "ADMSN-00001", class: "FORM 1" }), { sees: ["primary"] })).toMatchObject({ changes: [], refused: [{ row: 2, why: "Class can’t be “FORM 1”." }] })
    expect(plan(file({ admission: "ADMSN-00001", class: "FORM 1" })).changes).toHaveLength(1)
  })
})

it("the template says which student, then what a file can change", () => {
  expect(templateSheet()).toEqual({ name: "Enrollments", columns: ["Admission Number", "Student", "Class", "Day or boarding", "Gender"], rows: [] })
})
