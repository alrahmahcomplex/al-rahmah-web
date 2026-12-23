// What a standard table's Export and Print make (#811, prototype
// AWArJ7kASGbcg3GeC7UyVM v35): the three choices of what goes in, the kinds
// of file, a file's cells, and the A4 page both the PDF and the printer use.
// Pure, so the server, the sheets and their tests share one set of rules.

/** What goes in the file. Current view: the columns and rows on screen; the second leaves the filters and search out; the last takes every column too. */
export const TABLE_SCOPES = ["current_view", "unfiltered", "full"] as const
export type TableScope = (typeof TABLE_SCOPES)[number]
export const SCOPE_LABELS: Record<TableScope, string> = {
  current_view: "Current view",
  unfiltered: "Current view without filters",
  full: "Full table",
}

export const TABLE_OUTPUTS = ["xlsx", "csv", "pdf"] as const
export type TableOutput = (typeof TABLE_OUTPUTS)[number]
export const OUTPUT_LABELS: Record<TableOutput, string> = { xlsx: "Excel workbook", csv: "CSV", pdf: "PDF" }

/** A cell of an Excel workbook: a number stays a number, null is an empty cell. */
export type FileCell = string | number | null

/** A table as a workbook or CSV holds it. */
export type TableSheet = {
  /** The workbook's sheet name, such as "Interviews 2027". */
  name: string
  columns: string[]
  rows: FileCell[][]
}

/** The width of each column of a workbook, in characters: its longest value and a little more, 43 at the most. */
export function sheetWidths({ columns, rows }: Pick<TableSheet, "columns" | "rows">): number[] {
  return columns.map((label, at) => Math.min(40, rows.reduce((most, row) => Math.max(most, String(row[at] ?? "").length), label.length)) + 3)
}

/** Rows a page holds. */
export const ROWS_A_PAGE = 25

/** A table on paper: A4 sideways, the school's header on every page. */
export type PrintedTable = {
  /** The school the rows belong to. */
  school: string
  /** Such as "Interviews · 2027". */
  title: string
  /** "Exported 23 December 2026", or "Printed …". */
  stamp: string
  /** The full name of who made it, in capitals. */
  by: string
  /** What the rows are filtered by, or empty. */
  filters: string[]
  columns: string[]
  rows: string[][]
  /** One row and several, for the foot: "interview", "interviews". */
  nouns: [string, string]
}

/** The rows of each page; one empty page when there are none. */
export function pagesOf<Row>(rows: readonly Row[], size = ROWS_A_PAGE): Row[][] {
  if (rows.length === 0) return [[]]
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, at) => rows.slice(at * size, (at + 1) * size))
}

/** A page's foot: "1–25 of 86 interviews" and "Page 1 of 4". */
export function pageFoot(table: Pick<PrintedTable, "rows" | "nouns">, page: number, size = ROWS_A_PAGE): [string, string] {
  const total = table.rows.length
  const from = page * size + 1
  const to = Math.min(total, from + size - 1)
  const pages = Math.max(1, Math.ceil(total / size))
  return [`${total === 0 ? "0" : `${from}–${to}`} of ${total} ${total === 1 ? table.nouns[0] : table.nouns[1]}`, `Page ${page + 1} of ${pages}`]
}

/** The text sizes of a table on paper, in CSS pixels: 12, then smaller while it is too wide for the page, never under 9. */
export const PAGE_TEXT = { most: 12, least: 9, step: 0.25 } as const

/** The largest text size at which a table of this width fits the page. `widthAt` measures it at a size. */
export function fitText(widthAt: (size: number) => number, room: number): number {
  let size: number = PAGE_TEXT.most
  while (size > PAGE_TEXT.least && widthAt(size) > room) size = Math.max(PAGE_TEXT.least, size - PAGE_TEXT.step)
  return size
}
