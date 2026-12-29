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
  /** Which of `columns` says whose row it is, such as Student. A table too wide for one page has it on every page. */
  repeat?: number
  rows: string[][]
  /** One row and several, for the foot: "interview", "interviews". */
  nouns: [string, string]
}

/** The rows of each page; one empty page when there are none. */
export function pagesOf<Row>(rows: readonly Row[], size = ROWS_A_PAGE): Row[][] {
  if (rows.length === 0) return [[]]
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, at) => rows.slice(at * size, (at + 1) * size))
}

/** One page of paper: some of the rows, some of the columns, and its foot, "1–25 of 86 interviews" and "Page 1 of 4". */
export type PaperSheet = { rows: string[][]; part: PaperPart; foot: [string, string] }

/** Every page in the order it prints. A set of rows comes out whole, over all its columns, before the next set. */
export function sheetsOf(table: Pick<PrintedTable, "rows" | "nouns">, parts: readonly PaperPart[], size = ROWS_A_PAGE): PaperSheet[] {
  const total = table.rows.length
  const sets = pagesOf(table.rows, size)
  return sets.flatMap((rows, set) =>
    parts.map((part, at): PaperSheet => {
      const from = set * size + 1
      const count = `${total === 0 ? "0" : `${from}–${Math.min(total, from + size - 1)}`} of ${total} ${total === 1 ? table.nouns[0] : table.nouns[1]}`
      return { rows, part, foot: [count, `Page ${set * parts.length + at + 1} of ${sets.length * parts.length}`] }
    }),
  )
}

/** The text sizes of a table on paper, in CSS pixels: 12, then smaller while it is too wide for the page, never under 9. */
export const PAGE_TEXT = { most: 12, least: 9, step: 0.25 } as const

/** The columns of one page, in the order they print, and each one's share of the page's width. */
export type PaperPart = { columns: number[]; shares: number[] }

/**
 * How a table goes on paper: its text size, the same on every page, and the
 * columns of each page. One too wide for a page at the smallest text goes over
 * two, or as few as it needs. The columns keep their order and are cut where
 * the pages come out most even, and the `repeat` column is on every page.
 *
 * `widths` holds each column's longest text at 1px, `pad` the space either
 * side of a cell's text together, and `room` the width of a page.
 */
export function fitPaper(widths: readonly number[], { pad, room, repeat }: { pad: number; room: number; repeat?: number }): { size: number; parts: PaperPart[] } {
  const whole = widths.map((_, at) => at)
  let drawn = widths
  const wide = (columns: readonly number[], size: number) => columns.reduce((sum, at) => sum + drawn[at] * size + pad, 0)
  // A page filled exactly by a column cut to it may come out a hair over the sum.
  const tooWide = (columns: readonly number[]) => wide(columns, PAGE_TEXT.least) > room + 0.01
  if (tooWide(whole)) {
    // On more than one page, a column too wide for the room beside the name is cut off there: still more pages would not help it.
    const cap = (width: number, most: number) => Math.min(width, (most - pad) / PAGE_TEXT.least)
    const named = repeat === undefined ? 0 : cap(widths[repeat], room / 2) * PAGE_TEXT.least + pad
    drawn = widths.map((width, at) => cap(width, at === repeat ? room / 2 : room - named))
  }

  let pages = [whole]
  for (let count = 2; count <= whole.length && pages.some(tooWide); count += 1) pages = splitColumns(whole, count, repeat, (columns) => wide(columns, PAGE_TEXT.least))

  const widest = (size: number) => Math.max(...pages.map((columns) => wide(columns, size)))
  let size: number = PAGE_TEXT.most
  while (size > PAGE_TEXT.least && widest(size) > room) size = Math.max(PAGE_TEXT.least, size - PAGE_TEXT.step)
  return { size, parts: pages.map((columns) => ({ columns, shares: columns.map((at) => wide([at], size) / wide(columns, size)) })) }
}

/** The columns cut into `count` runs, so that the widest page is as narrow as it can be. */
function splitColumns(whole: readonly number[], count: number, repeat: number | undefined, wide: (columns: readonly number[]) => number): number[][] {
  const page = (from: number, to?: number) => {
    const run = whole.slice(from, to)
    return repeat === undefined || run.includes(repeat) ? run : [repeat, ...run]
  }
  // The best way to lay the columns from each one to the last on one page, then on one page more each time.
  let best = whole.map((from) => ({ most: wide(page(from)), pages: [page(from)] }))
  for (let used = 2; used <= count; used += 1) {
    const after = best
    best = whole.map((from) => {
      let found: (typeof best)[number] = { most: Infinity, pages: [] }
      for (let to = from + 1; to < whole.length; to += 1) {
        const most = Math.max(wide(page(from, to)), after[to].most)
        if (most < found.most) found = { most, pages: [page(from, to), ...after[to].pages] }
      }
      return found
    })
  }
  return best[0].pages
}
