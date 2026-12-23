import { schoolOfClass } from "@/lib/school-of-class"
import { formatDate } from "@/lib/school-calendar"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import { filterOn } from "@/lib/table-board"
import type { FileCell, PrintedTable, TableScope, TableSheet } from "@/lib/table-file"

import { INTERVIEW_COLUMNS, passes, searchTerms, sortRows, type BoardRow, type BoardState, type ColumnKey } from "./board"
import { COLUMN_LABELS, filtersOnWords, NONE_WORDS } from "./column-words"

// What the Interviews table's Export and Print take (#811, prototype
// AWArJ7kASGbcg3GeC7UyVM v35), worked out from the saved rows by the same
// search, filters and sort as the screen. Pure: the sheets count with it in
// the browser, and the server makes the files with it.

type ListState = Pick<BoardState, "q" | "filters" | "sort">

/** One Export or Print: the choice made, the year, the list as its address has it, and the columns in order. */
export type TableOut = {
  scope: TableScope
  year: number
  state: ListState
  columns: readonly ColumnKey[]
}

/** The rows a choice takes, in the order the list is sorted. Only Current view keeps the search and filters. */
export function scopeRows(scope: TableScope, rows: readonly BoardRow[], state: ListState): BoardRow[] {
  if (scope !== "current_view") return sortRows(rows, state.sort)
  const terms = searchTerms(state.q)
  return sortRows(
    rows.filter((row) => passes(row, state, terms)),
    state.sort,
  )
}

const valueOf = (row: BoardRow, key: ColumnKey) => (key === "sent" ? row.sentOn : INTERVIEW_COLUMNS.find((column) => column.key === key)!.value(row))

/** A cell of an Excel workbook or CSV: an empty one stays empty, and the S/N and score are numbers. */
export function fileCell(row: BoardRow, key: ColumnKey): FileCell {
  const value = valueOf(row, key)
  if (value === null || value === "") return null
  if (key === "registered" || key === "interviewed" || key === "sent") return formatDate(String(value))
  return typeof value === "number" ? value : String(value)
}

/** A cell on paper: the table's own words for an empty one, and % on a score. */
export function paperCell(row: BoardRow, key: ColumnKey): string {
  const cell = fileCell(row, key)
  if (cell === null) return NONE_WORDS[key] ?? ""
  return key === "score" ? `${cell}%` : String(cell)
}

/** The table as a workbook or CSV holds it. `rows` is the whole year. */
export function interviewsSheet({ scope, year, state, columns }: TableOut, rows: readonly BoardRow[]): TableSheet {
  return {
    name: `Interviews ${year}`,
    columns: columns.map((key) => COLUMN_LABELS[key]),
    rows: scopeRows(scope, rows, state).map((row) => columns.map((key) => fileCell(row, key))),
  }
}

/** The school a page is headed with: the one school the person sees, or for someone who sees both, the one every class picked in the filter belongs to. */
export function paperSchool(scope: TableScope, state: ListState, sees: readonly School[]): string {
  const filter = state.filters.class
  const options = scope === "current_view" && filterOn(filter) && filter && "options" in filter ? filter.options : []
  const picked = LEAD_CLASSES.filter((name) => options.includes(name)).map(schoolOfClass)
  const schools = new Set(new Set(sees).size > 1 && picked.length > 0 ? picked : sees)
  if (schools.size !== 1) return "Al-Rahmah Schools"
  return schools.has("secondary") ? "Al-Rahmah Secondary School" : "Al-Rahmah Pre & Primary School"
}

/** The table on paper, for the PDF and the printer. */
export function interviewsPaper(
  { scope, year, state, columns }: TableOut,
  { rows, sees, by, verb, today }: { rows: readonly BoardRow[]; sees: readonly School[]; by: string; verb: "Exported" | "Printed"; today: string },
): PrintedTable {
  return {
    school: paperSchool(scope, state, sees),
    title: `Interviews · ${year}`,
    stamp: `${verb} ${fullDate(today)}`,
    by: by.toUpperCase(),
    filters: scope === "current_view" ? filtersOnWords(columns, rows, state) : [],
    columns: columns.map((key) => COLUMN_LABELS[key]),
    rows: scopeRows(scope, rows, state).map((row) => columns.map((key) => paperCell(row, key))),
    nouns: ["interview", "interviews"],
  }
}

/** "23 December 2026". */
function fullDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))
}
