import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { fitPaper, sheetsOf, type PrintedTable } from "@/lib/table-file"
import { tablePdf } from "@/lib/table-pdf"

// A standard table on paper: when it goes over more than one page, and which
// columns and rows each page holds. The PDF and the printer share these rules.

const PAGE = { pad: 10, room: 1000 }
const columnsOf = (fit: ReturnType<typeof fitPaper>) => fit.parts.map((part) => part.columns)

describe("the columns of a page", () => {
  it("are all of them while the table fits, at smaller text if it must", () => {
    expect(fitPaper([20, 20, 20], { ...PAGE, repeat: 0 })).toMatchObject({ size: 12, parts: [{ columns: [0, 1, 2] }] })
    // 3 × (32 × 10 + 10) = 990.
    expect(fitPaper([32, 32, 32], { ...PAGE, repeat: 0 })).toMatchObject({ size: 10, parts: [{ columns: [0, 1, 2] }] })
    // A long name keeps its whole width: 90 × 10.75 + 2 × 10 = 987.5.
    expect(fitPaper([80, 10], { ...PAGE, repeat: 0 })).toMatchObject({ size: 10.75, parts: [{ columns: [0, 1], shares: [870 / 987.5, 117.5 / 987.5] }] })
    // Exactly full at the smallest text.
    expect(columnsOf(fitPaper([50, 50, 50], { ...PAGE, room: 1380, repeat: 0 }))).toEqual([[0, 1, 2]])
  })

  it("go over two pages when the table is too wide at the smallest text, cut where the pages are most even, with the row's name on both", () => {
    const fit = fitPaper([10, 10, 30, 20, 20, 20, 20, 20], { ...PAGE, repeat: 2 })
    expect(columnsOf(fit)).toEqual([
      [0, 1, 2, 3, 4],
      [2, 5, 6, 7],
    ])
    // Two pages leave room for larger text than one page's smallest: 5 columns, 90 wide at 1px, on 1000.
    expect(fit.size).toBe(10.5)
    for (const { shares } of fit.parts) expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  })

  it("start with the name when it comes later in the list, and go without it when it isn't printed", () => {
    expect(columnsOf(fitPaper([60, 60, 20], { ...PAGE, repeat: 2 }))).toEqual([
      [2, 0],
      [1, 2],
    ])
    expect(columnsOf(fitPaper([60, 60], PAGE))).toEqual([[0], [1]])
  })

  it("take a third page when two are not enough", () => {
    expect(columnsOf(fitPaper([20, 80, 80, 80], { ...PAGE, repeat: 0 }))).toEqual([
      [0, 1],
      [0, 2],
      [0, 3],
    ])
  })

  it("give a column wider than a page the room there is, and don't add pages for it", () => {
    const fit = fitPaper([20, 500, 20], { ...PAGE, repeat: 0 })
    expect(columnsOf(fit)).toEqual([
      [0, 1],
      [0, 2],
    ])
    expect(fit.size).toBe(9)
    expect(fit.parts[0].shares[0]).toBeCloseTo(0.19)
  })
})

const table = (rows: number): PrintedTable => ({
  school: "Al-Rahmah Schools",
  title: "Enrollments · 2027",
  stamp: "Exported 23 December 2026",
  by: "TEST MANAGER",
  filters: [],
  columns: ["Student", ...Array.from({ length: 15 }, (_, at) => `Column number ${at + 1}`)],
  repeat: 0,
  rows: Array.from({ length: rows }, (_, at) => [`SAMPLE ${at + 1}`, ...Array.from({ length: 15 }, () => "TZS 3,900,000")]),
  nouns: ["student", "students"],
})

describe("the pages of a table", () => {
  const parts = [
    { columns: [0, 1], shares: [0.5, 0.5] },
    { columns: [0, 2], shares: [0.5, 0.5] },
  ]
  it("print a set of rows over all its columns before the next set", () => {
    const sheets = sheetsOf(table(30), parts)
    expect(sheets.map((sheet) => [sheet.rows.length, sheet.part.columns, ...sheet.foot])).toEqual([
      [25, [0, 1], "1–25 of 30 students", "Page 1 of 4"],
      [25, [0, 2], "1–25 of 30 students", "Page 2 of 4"],
      [5, [0, 1], "26–30 of 30 students", "Page 3 of 4"],
      [5, [0, 2], "26–30 of 30 students", "Page 4 of 4"],
    ])
  })

  it("are one when there are no rows", () => {
    expect(sheetsOf(table(0), parts.slice(0, 1)).map((sheet) => sheet.foot)).toEqual([["0 of 0 students", "Page 1 of 1"]])
  })

  it("are the PDF's pages too", async () => {
    const pages = async (paper: PrintedTable) => Buffer.from(await tablePdf(paper)).toString("latin1").match(/\/Type \/Page\b/g)?.length
    expect(await pages(table(30))).toBe(4)
    const narrow = { ...table(30), columns: table(0).columns.slice(0, 4), rows: table(30).rows.map((row) => row.slice(0, 4)) }
    expect(await pages(narrow)).toBe(2)
  })
})
