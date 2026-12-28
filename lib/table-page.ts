import { DEFAULT_ROWS, parseRows, type RowsPerPage } from "@/components/kit/rows"
import { parsePage, pickWords, UUID } from "@/lib/list-board"
import type { Permission } from "@/lib/permissions"
import { formatDate } from "@/lib/school-calendar"
import {
  atStart,
  filterOn,
  parseTableAddress,
  passesFilters,
  resetFilters,
  sortTable,
  writeTableAddress,
  type BoardColumn,
  type TableFilter,
  type TableFilters,
  type TableSort,
  type ViewColumn,
} from "@/lib/table-board"
import type { FileCell } from "@/lib/table-file"

// A list page on the standard table, said once (#815): its columns, its
// search and its own order. The screen (app/staff/_table), the files and the
// printed page all read it, so a filter keeps the same rows everywhere. Pure,
// so the server and the browser share it.

/** One column: its rules (lib/table-board.ts), its name, and how it reads in a file, on paper and in "Filtered by". */
export type PageColumn<Row, Key extends string = string> = BoardColumn<Row> &
  ViewColumn & {
    key: Key
    /** The column's name: its heading, Change view, the files and the printed page. */
    label: string
    /** What an empty cell says on screen and on paper, such as "Not yet". A file leaves it empty. */
    noneLabel?: string
    /** Class and choice: the filter's chip for no value. */
    noneOption?: string
    /** What "Filtered by" calls a pick of more than one, such as "3 students"; "values" when left out. */
    noun?: string
    /** A value in words, on paper and in "Filtered by", when it isn't the value itself, such as 74%. A day is always written as a date. */
    written?: (value: string | number) => string
    /** Class and choice: how "Filtered by" says the options ticked, when their names alone don't say it. */
    optionWords?: (options: readonly string[]) => string
    /** What a file's cell holds, when it isn't the column's own value. */
    file?: (row: Row) => FileCell
    /**
     * For a value some people who open the page must not see at all. Without
     * the permission the column doesn't exist for them: not on screen, in
     * Change view, the Filter menu, the address, a filter, a sort, the search,
     * a count, a file, the printed page or "Filtered by" (`seenTable`, `seenRows`).
     *
     * If everyone who opens the page sees the value, use `needsToTakeOut`.
     */
    needsToSee?: {
      permission: Permission
      /** The row without this value, wherever the row holds it, so the search, the order and the other columns can't give it away. */
      without: (row: Row) => Row
    }
    /**
     * For a value everyone who opens the page sees, but only some may take
     * away, such as an agent's mobile. Without the permission, Export and
     * Print leave the column out (`takenColumns`). It still filters and sorts,
     * so Current view holds the same rows as the screen; that gives away
     * nothing the person can't already read there.
     *
     * If anyone who opens the page must not see the value, use `needsToSee`:
     * here, a filter or a sort would tell them what it is.
     */
    needsToTakeOut?: Permission
  }

/**
 * A column only the Full table of Export and Print holds (#826), such as the
 * custodian. The list never has it: not on screen, in Change view, a filter, a
 * sort, the address or the search, and no other choice can ask for it.
 *
 * `needsToTakeOut` leaves it out as it does a column of the list. There is no
 * `needsToSee`: rows on the page must not hold its value at all, so a page
 * reads it only when the column goes out (`RowsAsk.columns`).
 */
export type FullTableColumn<Row> = Omit<PageColumn<Row>, "needsToSee" | "always" | "hidden">

/**
 * A filter that is no column's: the list a link opens (one import), or a
 * group only the Filter menu has. It lives in the address under `param`, so
 * Export and Print of the Current view narrow by it as the screen does.
 */
export type PageFilter<Row> = {
  param: string
  /** The value the address holds, tidied; null when it can't be read, and so narrows nothing. */
  read: (value: string) => string | null
  passes: (row: Row, value: string) => boolean
  /** How "Filtered by" says it, when no `FilterNames` does. */
  words: (value: string) => string
}

/**
 * What "Filtered by" calls the page's own filters that are on, by their param,
 * when the words come from the database, such as the file an import read. The
 * page passes them to `useTableList`, its `TableSource` to the printed page.
 */
export type FilterNames = Readonly<Record<string, string>>

export type TablePage<Row, Key extends string = string> = {
  /** Names the page's view cookie and its files, such as "interviews". Kept on people's computers, so it never changes. */
  key: string
  /** Names the view cookie, when people with different columns must not share one saved view; `key` when left out. The files keep `key`. */
  viewKey?: string
  /** The page's name, on the sheet and the printed page. */
  title: string
  /** One row and several: "interview", "interviews". */
  nouns: readonly [string, string]
  /** In the order the table shows them. */
  columns: readonly PageColumn<Row, Key>[]
  /** What Full table adds after them. Their keys differ from the columns'. */
  fullTable?: readonly FullTableColumn<Row>[]
  /**
   * Whether a row answers the words typed in the search. It must never match a value the reader may not see, or the
   * rows that come back give the value away. A `needsToSee` column's value is already gone from the row by then; any
   * other such value a row holds must not be searched, and is better not read at all.
   */
  matches: (row: Row, terms: readonly string[]) => boolean
  /** The page's own order, with no sort chosen. */
  order: (a: Row, b: Row) => number
  /** The list is one enrollment year's: its files and pages name the year. */
  yearly?: boolean
  pageFilters?: readonly PageFilter<Row>[]
}

/**
 * The page as someone with these permissions sees it: a column whose `needsToSee` they lack is gone. The address, the
 * filters, the sort, the search, the files and the paper all work from this. With nothing to hide it is the page itself.
 */
export function seenTable<Row, Key extends string>(table: TablePage<Row, Key>, permissions: readonly Permission[]): TablePage<Row, Key> {
  const columns = table.columns.filter(({ needsToSee }) => !needsToSee || permissions.includes(needsToSee.permission))
  return columns.length === table.columns.length ? table : { ...table, columns }
}

declare const seen: unique symbol

/**
 * Rows as the person reading may see them. Only the server makes them (`seenRows` and `readSeenRows` in
 * app/staff/_table/seen-rows.ts), and the list and the More button take nothing else, so a page that sends the
 * browser its rows as it read them doesn't compile. Never cast to this type.
 */
export type SeenRows<Row> = readonly Row[] & { readonly [seen]: true }

/** What the address asks of a list. */
export type TableState = {
  q: string
  /** Each column's filter, by column key. */
  filters: TableFilters
  /** The page's own filters that are on, by their param. */
  own: Readonly<Record<string, string>>
  /** null: the page's own order. */
  sort: TableSort | null
  page: number
  /** Rows a page shows: 25, 50 or 100. */
  rows: RowsPerPage
  /** The row whose sheet is open. */
  open: string | null
}

export const EMPTY_TABLE: TableState = { q: "", filters: {}, own: {}, sort: null, page: 1, rows: DEFAULT_ROWS, open: null }

/** A list as its page opens it: `EMPTY_TABLE`, with any column's `start` ticked. */
export function startTable<Row>(table: TablePage<Row>): TableState {
  return { ...EMPTY_TABLE, filters: resetFilters(table.columns, {}, table.columns.map((column) => column.key)) }
}

/** What narrows and orders a list. */
export type ListState = Pick<TableState, "q" | "filters" | "own" | "sort">

// ---------- the address ----------

type Params = {
  get(name: string): string | null
  getAll(name: string): string[]
}

/**
 * What the address asks of the list. Anything unreadable means no filter, the page's own order and the first page.
 * With no rows in the address, `rows` is what this computer last picked (its cookie), or 50.
 */
export function parseTableState<Row>(table: TablePage<Row>, params: Params, rows: RowsPerPage = DEFAULT_ROWS): TableState {
  const { filters, sort } = parseTableAddress(params, table.columns)
  const own: Record<string, string> = {}
  for (const { param, read } of table.pageFilters ?? []) {
    const asked = params.get(param)
    const value = asked === null ? null : read(asked)
    if (value !== null) own[param] = value
  }
  const open = params.get("open")
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    filters,
    own,
    sort,
    page: parsePage(params.get("page")),
    rows: parseRows(params.get("rows")) ?? rows,
    open: open && UUID.test(open) ? open : null,
  }
}

/**
 * The address's query for a list, without the year: defaults are left out.
 * Rows per page is left out only when it equals `remembered`; null always
 * writes it. The list writes its own address with null, so a shared or saved
 * address shows the same rows on any computer; a link into the list from
 * elsewhere leaves 50 out, so the computer's own pick applies.
 */
export function tableQuery<Row>(table: TablePage<Row>, state: TableState, remembered: RowsPerPage | null = DEFAULT_ROWS): URLSearchParams {
  const params = new URLSearchParams()
  if (state.q.trim()) params.set("q", state.q)
  writeTableAddress(params, table.columns, { filters: state.filters, sort: state.sort })
  for (const { param } of table.pageFilters ?? []) if (param in state.own) params.set(param, state.own[param])
  if (state.page > 1) params.set("page", String(state.page))
  if (state.rows !== remembered) params.set("rows", String(state.rows))
  if (state.open) params.set("open", state.open)
  return params
}

// ---------- the rows ----------

/** Whether a row passes the search, the page's own filters and every column's filter, leaving out `skip` (for that column's own list). */
export function passes<Row>(table: TablePage<Row>, row: Row, state: Pick<ListState, "filters" | "own">, terms: readonly string[], skip?: string): boolean {
  return (
    passesFilters(table.columns, row, state.filters, skip) &&
    (table.pageFilters ?? []).every(({ param, passes: keeps }) => !(param in state.own) || keeps(row, state.own[param])) &&
    table.matches(row, terms)
  )
}

/** The rows in the chosen order; with no sort, the page's own. Empty values go last either way; ties follow the page's own order. */
export function sortRows<Row>(table: TablePage<Row>, rows: readonly Row[], sort: TableSort | null): Row[] {
  return sortTable(rows, table.columns, sort, table.order)
}

// ---------- "Filtered by" ----------

const columnOf = <Row,>(table: TablePage<Row>, key: string) => table.columns.find((column) => column.key === key)!

/** A value in the column's own words: a day as a date, a score as 74%. */
export function writtenValue<Row>(column: PageColumn<Row>, value: string | number): string {
  if (column.written) return column.written(value)
  return column.type === "date" ? formatDate(String(value)) : String(value)
}

/** How "Filtered by" says a column's filter. `listed` is the values its tick-box list shows. */
export function filterWords<Row>(column: PageColumn<Row>, filter: TableFilter, listed: readonly string[]): string {
  const { label, noneOption: none } = column
  const show = (value: string) => writtenValue(column, value)
  if ("pick" in filter) return `${label}: ${pickWords(filter.pick, listed, column.noun ?? "values", (value) => (value === "" ? (none ?? "none") : show(value)))}`
  if ("range" in filter) {
    const { from, to } = filter.range
    const range = from && to ? (from === to ? show(from) : `${show(from)} to ${show(to)}`) : from ? `from ${show(from)}` : `up to ${show(to)}`
    return `${label} ${range}`
  }
  if (column.optionWords) return column.optionWords(filter.options)
  return filter.options.map((option) => (option === "" ? (none ?? "None") : option)).join(", ")
}

/** The values of a column's own list: those of the rows the search and the other filters leave. */
export function listedValues<Row>(table: TablePage<Row>, key: string, rows: readonly Row[], state: Pick<ListState, "filters" | "own">, terms: readonly string[]): string[] {
  const column = columnOf(table, key)
  return [...new Set(rows.filter((row) => passes(table, row, state, terms, key)).map((row) => String(column.value(row) ?? "")))]
}

/**
 * Every filter that is on: the page's own first, then the columns', in the
 * order of the keys given. A column with a `start` says nothing while it has
 * it, as the page opens that way, and "Every status" once it is taken off.
 * `start` says it too, for a printed page, which is read without the screen,
 * even when its column isn't on the page.
 */
export function filtersOnWords<Row>(
  table: TablePage<Row>,
  keys: readonly string[],
  rows: readonly Row[],
  state: Pick<ListState, "filters" | "own">,
  terms: readonly string[],
  { names = {}, start = false }: { names?: FilterNames; start?: boolean } = {},
): string[] {
  const columnWords = (column: PageColumn<Row>): string[] => {
    const filter = state.filters[column.key]
    if (!filterOn(filter)) return column.start ? [`Every ${column.label.toLowerCase()}`] : []
    if (!start && atStart(column, filter)) return []
    return [filterWords(column, filter, "options" in filter ? [] : listedValues(table, column.key, rows, state, terms))]
  }
  const left = start ? table.columns.filter((column) => !keys.includes(column.key) && !column.needsToTakeOut && atStart(column, state.filters[column.key])) : []
  return [
    ...(table.pageFilters ?? []).filter(({ param }) => param in state.own).map(({ param, words }) => names[param] ?? words(state.own[param])),
    ...keys.map((key) => columnOf(table, key)).flatMap(columnWords),
    ...left.flatMap(columnWords),
  ]
}
