import { searchTerms } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { schoolOfClass } from "@/lib/school-of-class"
import { formatDate } from "@/lib/school-calendar"
import { LEAD_CLASSES } from "@/lib/services/leads"
import type { School } from "@/lib/services/no-access"
import { filterOn } from "@/lib/table-board"
import type { FileCell, PrintedTable, TableScope, TableSheet } from "@/lib/table-file"

import { filtersOnWords, passes, seenTable, sortRows, writtenValue, type FilterNames, type ListState, type PageColumn, type TablePage } from "./table-page"

// What a standard table's Export and Print take (#811, prototype
// AWArJ7kASGbcg3GeC7UyVM v35), for any page (#815), worked out from the saved
// rows by the same search, filters and sort as the screen. Pure: the sheets
// count with it in the browser, and the server makes the files with it.

/** One Export or Print: the choice made, the year (null on a page without one), the list as its address has it, and the columns in order. */
export type TableOut<Key extends string = string> = {
  scope: TableScope
  year: number | null
  state: ListState
  columns: readonly Key[]
}

/** The columns a person may take out of the page: those they see, but for any whose `needsToTakeOut` they lack. */
export function takenColumns<Row, Key extends string>(table: TablePage<Row, Key>, permissions: readonly Permission[]): Key[] {
  return seenTable(table, permissions)
    .columns.filter(({ needsToTakeOut }) => needsToTakeOut === undefined || permissions.includes(needsToTakeOut))
    .map((column) => column.key)
}

/** The columns Full table takes: every one the person may take out, then those only it holds (`fullTable`). */
export function fullTableColumns<Row>(table: TablePage<Row>, permissions: readonly Permission[]): string[] {
  const added = (table.fullTable ?? []).filter(({ needsToTakeOut }) => needsToTakeOut === undefined || permissions.includes(needsToTakeOut))
  return [...takenColumns(table, permissions), ...added.map((column) => column.key)]
}

/** The rows a choice takes, in the order the list is sorted. Only Current view keeps the search and filters. */
export function scopeRows<Row>(table: TablePage<Row>, scope: TableScope, rows: readonly Row[], state: ListState): Row[] {
  if (scope !== "current_view") return sortRows(table, rows, state.sort)
  const terms = searchTerms(state.q)
  return sortRows(
    table,
    rows.filter((row) => passes(table, row, state, terms)),
    state.sort,
  )
}

/** A cell of an Excel workbook or CSV: an empty one stays empty, a number stays a number, and a day is written as a date. */
export function fileCell<Row>(column: PageColumn<Row>, row: Row): FileCell {
  if (column.file) return column.file(row)
  const value = column.value(row)
  if (value === null || value === "") return null
  return column.type === "date" ? formatDate(String(value)) : value
}

/** A cell on paper: the table's own words for an empty one, and for a value such as a score's %. */
export function paperCell<Row>(column: PageColumn<Row>, row: Row): string {
  const cell = fileCell(column, row)
  if (cell === null) return column.noneLabel ?? ""
  return column.type === "date" ? String(cell) : writtenValue(column, cell)
}

const columnsOf = <Row,>(table: TablePage<Row>, keys: readonly string[]): PageColumn<Row>[] => {
  const every: readonly PageColumn<Row>[] = [...table.columns, ...(table.fullTable ?? [])]
  return keys.map((key) => every.find((column) => column.key === key)!)
}

/** The table as a workbook or CSV holds it. `rows` is the whole list. */
export function tableSheet<Row>(table: TablePage<Row>, { scope, year, state, columns: keys }: TableOut, rows: readonly Row[]): TableSheet {
  const columns = columnsOf(table, keys)
  return {
    name: year === null ? table.title : `${table.title} ${year}`,
    columns: columns.map((column) => column.label),
    rows: scopeRows(table, scope, rows, state).map((row) => columns.map((column) => fileCell(column, row))),
  }
}

const BOTH_SCHOOLS = "Al-Rahmah Schools"

/**
 * The school a page is headed with. A table with no class column belongs to the whole complex, whoever reads it.
 * Otherwise it is the one school the person sees, or for someone who sees both, the one every class picked in the class
 * filter belongs to.
 */
export function paperSchool<Row>(table: TablePage<Row>, scope: TableScope, state: ListState, sees: readonly School[]): string {
  const classes = table.columns.find((column) => column.type === "class")
  if (!classes) return BOTH_SCHOOLS
  const filter = state.filters[classes.key]
  const options = scope === "current_view" && filterOn(filter) && filter && "options" in filter ? filter.options : []
  const picked = LEAD_CLASSES.filter((name) => options.includes(name)).map(schoolOfClass)
  const schools = new Set(new Set(sees).size > 1 && picked.length > 0 ? picked : sees)
  if (schools.size !== 1) return BOTH_SCHOOLS
  return schools.has("secondary") ? "Al-Rahmah Secondary School" : "Al-Rahmah Pre & Primary School"
}

/** The table on paper, for the PDF and the printer. */
export function tablePaper<Row>(
  table: TablePage<Row>,
  { scope, year, state, columns: keys }: TableOut,
  { rows, sees, by, verb, today, names }: { rows: readonly Row[]; sees: readonly School[]; by: string; verb: "Exported" | "Printed"; today: string; names?: FilterNames },
): PrintedTable {
  const columns = columnsOf(table, keys)
  // The column a list can't hide is the one that says whose row it is.
  const repeat = columns.findIndex((column) => column.always)
  return {
    school: paperSchool(table, scope, state, sees),
    title: year === null ? table.title : `${table.title} · ${year}`,
    stamp: `${verb} ${fullDate(today)}`,
    by: by.toUpperCase(),
    filters: scope === "current_view" ? filtersOnWords(table, keys, rows, state, searchTerms(state.q), { names, start: true }) : [],
    columns: columns.map((column) => column.label),
    repeat: repeat < 0 ? undefined : repeat,
    rows: scopeRows(table, scope, rows, state).map((row) => columns.map((column) => paperCell(column, row))),
    nouns: [...table.nouns],
  }
}

/** "23 December 2026". */
function fullDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))
}
