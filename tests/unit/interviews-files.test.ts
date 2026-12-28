import { describe, expect, it, vi } from "vitest"

const recorded = vi.hoisted(() => vi.fn())
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/lib/services/table-export", () => ({ recordTableExport: recorded }))
vi.mock("@/lib/services/interview-list", () => ({ listYearInterviews: async () => ({ ok: true, data: [] }) }))
vi.mock("@/lib/services/result-release", () => ({ listYearReleaseStatus: async () => ({ ok: true, data: new Map() }) }))

import nextConfig from "@/next.config"
import { seenRows } from "@/app/staff/_table/seen-rows"
import { readAsk, takeOut } from "@/app/staff/_table/take-out"
import { boardQuery, INTERVIEW_COLUMNS, INTERVIEWS_TABLE, parseBoard, type BoardRow, type ColumnKey } from "@/app/staff/interviews/board"
import { IMPORT_COLUMNS, planImport, readDay, templateSheet, type ImportRows } from "@/app/staff/interviews/import-plan"
import { INTERVIEWS_SOURCE } from "@/app/staff/interviews/table-source"
import type { RowDrafts } from "@/components/kit"
import { readImportFile } from "@/lib/import"
import type { School } from "@/lib/services/no-access"
import type { StaffMember } from "@/lib/services/staff-auth"
import { paperSchool, tablePaper, tableSheet, takenColumns } from "@/lib/table-out"
import { seenTable } from "@/lib/table-page"
import { PDF_FILES, tablePdf } from "@/lib/table-pdf"
import { sheetCsv } from "@/lib/table-sheet"

// Export, Print and Import on the Interviews table (#811, prototype v35).

const TODAY = "2026-12-23"

const row = (serialNumber: number, change: Partial<BoardRow> = {}): BoardRow => ({
  id: `00000000-0000-4000-8000-${String(serialNumber).padStart(12, "0")}`,
  leadId: `1ead0000-0000-4000-8000-${String(serialNumber).padStart(12, "0")}`,
  serialNumber,
  admissionNumber: `ADMSN-${String(serialNumber).padStart(5, "0")}`,
  studentName: `SAMPLE ${serialNumber}`,
  className: "STD 3",
  dayOrBoarding: "Day",
  gender: "Girl",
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

const passed = row(2, { className: "FORM 1", interviewedOn: "2026-12-15", result: "Passed", score: 74, status: "Interviewed" })
const ROWS = [row(1), passed, row(3)]
const all = INTERVIEW_COLUMNS.map((column) => column.key)
const list = (query: string) => parseBoard(new URLSearchParams(query))

describe("what an export or print takes", () => {
  it("is the whole table and its rows as they are, for everyone who opens the page", () => {
    expect(seenTable(INTERVIEWS_TABLE, [])).toBe(INTERVIEWS_TABLE)
    expect(seenRows(INTERVIEWS_TABLE, { permissions: [] }, ROWS)).toBe(ROWS)
    expect(takenColumns(INTERVIEWS_TABLE, [])).toEqual(all)
  })

  it("reads back what the sheet asked, and refuses a column or choice there isn't", () => {
    const sent = boardQuery({ ...list("q=sample+2"), page: 1, open: null }).toString()
    const ask = { year: "2027", scope: "current_view", list: sent, columns: ["student", "sn"] }
    expect(readAsk(INTERVIEWS_TABLE, ask, [])).toMatchObject({ year: 2027, scope: "current_view", columns: ["student", "sn"], state: { q: "sample 2" } })
    expect(readAsk(INTERVIEWS_TABLE, { ...ask, scope: "full" }, [])?.columns).toEqual(all)
    for (const bad of [{ columns: [] }, { columns: ["student", "student"] }, { columns: ["guardian_phone"] }, { scope: "all" }, { year: "20x7" }])
      expect(readAsk(INTERVIEWS_TABLE, { ...ask, ...bad }, [])).toBeNull()
  })

  it("keeps the search for Current view only, with the columns in the order asked", () => {
    const out = { year: 2027, state: list("q=ADMSN-00002"), columns: ["student", "score", "interviewed", "result"] as ColumnKey[] }
    expect(tableSheet(INTERVIEWS_TABLE, { ...out, scope: "current_view" }, ROWS)).toMatchObject({
      columns: ["Student", "Score", "Interviewed", "Result"],
      rows: [["SAMPLE 2", 74, "15 Dec 2026", "Passed"]],
    })
    const everyone = tableSheet(INTERVIEWS_TABLE, { ...out, scope: "unfiltered" }, ROWS)
    expect(everyone.rows).toHaveLength(3)
    // An empty cell stays empty in a file, and says so on paper.
    expect(everyone.rows).toContainEqual(["SAMPLE 1", null, null, null])
    const paper = tablePaper(INTERVIEWS_TABLE, { ...out, scope: "unfiltered" }, { rows: ROWS, sees: ["primary", "secondary"], by: "Test Manager", verb: "Printed", today: TODAY })
    expect(paper).toMatchObject({ school: "Al-Rahmah Schools", title: "Interviews · 2027", stamp: "Printed 23 December 2026", by: "TEST MANAGER" })
    expect(paper.rows).toContainEqual(["SAMPLE 1", "–", "Not yet", "No result yet"])
    expect(paper.rows).toContainEqual(["SAMPLE 2", "74%", "15 Dec 2026", "Passed"])
  })

  it("makes a PDF, from files the deployed route is given", async () => {
    const paper = tablePaper(INTERVIEWS_TABLE, { scope: "full", year: 2027, state: list(""), columns: all }, { rows: ROWS, sees: ["primary"], by: "Test", verb: "Exported", today: TODAY })
    expect(Buffer.from((await tablePdf(paper)).slice(0, 5)).toString()).toBe("%PDF-")
    const traced = nextConfig.outputFileTracingIncludes?.["/staff/*/export"]
    expect(traced).toEqual(expect.arrayContaining(PDF_FILES.map((file) => `./${file}`)))
  })
})

describe("the school a page is headed with", () => {
  const primary = "Al-Rahmah Pre & Primary School"
  const both = "Al-Rahmah Schools"
  it("is the person's own, and for someone who sees both, the one every class picked belongs to", () => {
    for (const query of ["", "class=FORM+1", "class=STD+1,FORM+1", "class=none"]) expect(paperSchool(INTERVIEWS_TABLE, "current_view", list(query), ["primary"])).toBe(primary)
    expect(paperSchool(INTERVIEWS_TABLE, "current_view", list("class=STD+1,STD+2"), ["primary", "secondary"])).toBe(primary)
    expect(paperSchool(INTERVIEWS_TABLE, "current_view", list("class=FORM+1"), ["primary", "secondary"])).toBe("Al-Rahmah Secondary School")
    for (const query of ["", "class=none", "class=STD+1,FORM+1"]) expect(paperSchool(INTERVIEWS_TABLE, "current_view", list(query), ["primary", "secondary"])).toBe(both)
    // The other choices take every class, whatever the filter says.
    expect(paperSchool(INTERVIEWS_TABLE, "full", list("class=FORM+1"), ["primary", "secondary"])).toBe(both)
  })
})

describe("the record before the rows", () => {
  it("gives no rows when the export could not be recorded", async () => {
    const staff = { permissions: ["leads.view", "school.primary"] } as unknown as StaffMember
    const out = { scope: "full" as const, year: 2027, state: list(""), columns: all }
    recorded.mockResolvedValueOnce({ ok: false, error: "unavailable" })
    expect(await takeOut(INTERVIEWS_SOURCE, staff, out, "csv")).toEqual({ ok: false, error: "unavailable" })
    recorded.mockResolvedValueOnce({ ok: true, data: null })
    expect(await takeOut(INTERVIEWS_SOURCE, staff, out, "csv")).toEqual({ ok: true, data: { rows: [], count: 0 } })
  })
})

const HEADERS = Object.fromEntries(IMPORT_COLUMNS.map(({ key, header }) => [key, header])) as Record<ColumnKey, string>

function file(...cells: Partial<Record<ColumnKey, string>>[]): ImportRows {
  return cells.map((given, index) => ({ sheetRow: index + 2, cells: Object.fromEntries(all.map((key) => [key, given[key] ?? ""])) as Record<ColumnKey, string> }))
}

type PlanWith = { rows?: BoardRow[]; drafts?: Record<string, RowDrafts>; may?: (key: ColumnKey) => boolean; sees?: School[] }
const plan = (records: ImportRows, { rows = ROWS, drafts = {}, may = () => true, sees = ["primary", "secondary"] }: PlanWith = {}) =>
  planImport(records, { rows, drafts: (id) => drafts[id], mayEdit: may, sees, today: TODAY })

describe("what an imported file changes", () => {
  it("puts a file exported from the table back with no changes", () => {
    const csv = sheetCsv(tableSheet(INTERVIEWS_TABLE, { scope: "full", year: 2027, state: list(""), columns: all }, ROWS))
    const read = readImportFile(new TextEncoder().encode(csv), IMPORT_COLUMNS)
    if (!read.ok) throw new Error(JSON.stringify(read.error))
    const back = plan(read.data.rows)
    expect(back).toMatchObject({ changes: [], rows: 0, refused: [] })
    expect(back.locked).not.toContain(HEADERS.student)
    expect(back.locked).not.toContain(HEADERS.class)
  })

  it("keeps a retaken student's two interviews apart by their S/N, and asks for it when it is missing", () => {
    // Exported with the older interview first, as a file sorted by S/N is.
    const rows = [row(4, { result: "Failed", score: 1, interviewedOn: "2026-10-02" }), row(9, { admissionNumber: "ADMSN-00004", result: "Passed", score: 66, interviewedOn: "2026-12-15" })]
    const csv = sheetCsv(tableSheet(INTERVIEWS_TABLE, { scope: "full", year: 2027, state: list("sort=sn"), columns: all }, rows))
    const read = readImportFile(new TextEncoder().encode(csv), IMPORT_COLUMNS)
    if (!read.ok) throw new Error(JSON.stringify(read.error))
    expect(plan(read.data.rows, { rows })).toMatchObject({ changes: [], refused: [] })

    const { changes, refused } = plan(
      file({ admission: "ADMSN-00004", sn: "4", score: "35" }, { admission: "ADMSN-00004", score: "70" }, { admission: "ADMSN-00004", sn: "5", score: "70" }),
      { rows },
    )
    expect(changes).toEqual([{ id: rows[0].id, key: "score", from: 1, to: 35 }])
    expect(refused).toEqual([
      { row: 3, why: "ADMSN-00004 has 2 interviews this year. Add the S/N of the one to change." },
      { row: 4, why: "S/N 5 is not an interview of ADMSN-00004." },
    ])
    // 74% and 100% typed in Excel arrive as 0.74 and 1.
    expect(plan(file({ admission: "ADMSN-00004", sn: "9", score: "1" }), { rows }).refused).toEqual([{ row: 2, why: "Write the score as 74, not 74%." }])
  })

  it("brings today's date with a first result, keeps the file's own date, and leaves empty cells alone", () => {
    const [first, third] = [ROWS[0].id, ROWS[2].id]
    const { changes, rows, refused } = plan(file({ admission: "admsn-00001", result: "passed", score: "81%" }, { admission: "ADMSN-00003", result: "Failed", interviewed: "20/12/2026", score: "30", class: "std 4" }))
    expect(refused).toEqual([])
    expect(rows).toBe(2)
    expect(changes).toEqual(
      expect.arrayContaining([
        { id: first, key: "result", from: null, to: "Passed" },
        { id: first, key: "interviewed", from: null, to: TODAY },
        { id: first, key: "score", from: null, to: 81 },
        { id: third, key: "interviewed", from: null, to: "2026-12-20" },
        { id: third, key: "score", from: null, to: 30 },
        { id: third, key: "class", from: "STD 3", to: "STD 4" },
      ]),
    )
    expect(changes).toHaveLength(7)
  })

  it("compares with a change that already waits, and keeps the saved value as where it started", () => {
    const waiting = { [ROWS[0].id]: { class: { from: "STD 3", to: "STD 4" } } }
    expect(plan(file({ admission: "ADMSN-00001", class: "STD 4" }), { drafts: waiting }).changes).toEqual([])
    expect(plan(file({ admission: "ADMSN-00001", class: "STD 5" }), { drafts: waiting }).changes).toEqual([{ id: ROWS[0].id, key: "class", from: "STD 3", to: "STD 5" }])
  })

  it("leaves a row out whole, with why", () => {
    const { changes, refused } = plan(
      file(
        { student: "SAMPLE 1" },
        { admission: "ADMSN-99999" },
        { admission: "ADMSN-00001", class: "STD 4", boarding: "Weekly" },
        { admission: "ADMSN-00001", class: "STD 4" },
        { admission: "ADMSN-00003", score: "60" },
        { admission: "ADMSN-00002", class: "STD 3" },
      ),
      { sees: ["secondary"] },
    )
    expect(changes).toEqual([])
    expect(refused).toEqual([
      { row: 2, why: "No Admission Number." },
      { row: 3, why: "No student with Admission Number ADMSN-99999." },
      { row: 4, why: "Class can’t be “STD 4”." },
      { row: 5, why: "The same interview as row 4." },
      { row: 6, why: "Pick a Result first. The date and score come with it." },
      { row: 7, why: "Class can’t be “STD 3”." },
    ])
  })

  it("gives a template that says which interview, then what the person can edit", () => {
    expect(templateSheet((key) => key === "score")).toMatchObject({ columns: ["Admission Number", "S/N", "Student", "Score"], rows: [] })
  })

  it("never changes a column the person can't edit, and names it", () => {
    const { changes, locked } = plan(file({ admission: "ADMSN-00001", status: "Interviewed", class: "STD 4", fee: "Paid" }), { may: (key) => key === "class" })
    expect(changes.map((change) => change.key)).toEqual(["class"])
    expect(locked).toEqual(["Status", "Interview fee"])
  })

  it("reads a day the ways a school writes it, and never a day there isn't", () => {
    for (const text of ["2026-12-05", "5 Dec 2026", "05 December 2026", "5/12/2026", "05.12.2026"]) expect(readDay(text)).toBe("2026-12-05")
    expect(readDay("3 Sept 2026")).toBe("2026-09-03")
    for (const text of ["31/02/2026", "12/15/2026", "yesterday", "5 Dez 2026"]) expect(readDay(text)).toBeNull()
  })
})
