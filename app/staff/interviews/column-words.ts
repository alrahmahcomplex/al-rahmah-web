import { pickWords } from "@/lib/list-board"
import { formatDate } from "@/lib/school-calendar"
import { filterOn, type TableFilter, type TableFilters } from "@/lib/table-board"

import { INTERVIEW_COLUMNS, passes, searchTerms, type BoardRow, type BoardState, type ColumnKey } from "./board"

// The Interviews columns' names and what each says when it is empty, and how
// "Filtered by" words a filter: the table, the Save check, the files and the
// printed page all say it the same way. Pure, so the server shares it.

export const COLUMN_LABELS: Record<ColumnKey, string> = {
  sn: "S/N",
  registered: "Registered",
  student: "Student",
  admission: "Admission Number",
  status: "Status",
  gender: "Gender",
  class: "Class",
  boarding: "Day or boarding",
  interviewed: "Interviewed",
  result: "Result",
  score: "Score",
  fee: "Interview fee",
  sent: "Result sent",
}

/** What an empty cell says on screen and on paper. */
export const NONE_WORDS: Partial<Record<ColumnKey, string>> = {
  gender: "Not given",
  interviewed: "Not yet",
  result: "No result yet",
  score: "–",
  sent: "Not sent",
}

/** The filter option for a column's empty cells. */
export const NONE_OPTIONS: Partial<Record<ColumnKey, string>> = { gender: "Not given", result: "No result yet" }

/** What "Filtered by" calls a pick of more than one, such as "3 students". */
export const COLUMN_NOUNS: Partial<Record<ColumnKey, string>> = { sn: "numbers", student: "students", admission: "numbers", score: "scores" }

const columnOf = (key: ColumnKey) => INTERVIEW_COLUMNS.find((column) => column.key === key)!

/** How "Filtered by" says a column's filter. `listed` is the values its tick-box list shows. */
export function filterWords(key: ColumnKey, filter: TableFilter, listed: readonly string[]): string {
  const label = COLUMN_LABELS[key]
  const none = NONE_OPTIONS[key]
  const show = (value: string) => (columnOf(key).type === "date" ? formatDate(value) : key === "score" ? `${value}%` : value)
  if ("pick" in filter) return `${label}: ${pickWords(filter.pick, listed, COLUMN_NOUNS[key] ?? "values", (value) => (value === "" ? (none ?? "none") : show(value)))}`
  if ("range" in filter) {
    const { from, to } = filter.range
    const range = from && to ? (from === to ? show(from) : `${show(from)} to ${show(to)}`) : from ? `from ${show(from)}` : `up to ${show(to)}`
    return `${label} ${range}`
  }
  if (key === "sent") return `Result ${filter.options.map((option) => option.toLowerCase()).join(", ")}`
  return filter.options.map((option) => (option === "" ? (none ?? "None") : option)).join(", ")
}

/** The values of a column's own list: those of the rows the search and the other filters leave. */
export function listedValues(key: ColumnKey, rows: readonly BoardRow[], state: Pick<BoardState, "filters">, terms: readonly string[]): string[] {
  const column = columnOf(key)
  return [...new Set(rows.filter((row) => passes(row, state, terms, key)).map((row) => String(column.value(row) ?? "")))]
}

/** Every filter that is on, in the order of the columns given. */
export function filtersOnWords(keys: readonly ColumnKey[], rows: readonly BoardRow[], state: { filters: TableFilters; q: string }): string[] {
  const terms = searchTerms(state.q)
  return keys.filter((key) => filterOn(state.filters[key])).map((key) => filterWords(key, state.filters[key], listedValues(key, rows, state, terms)))
}
