import { DAY, parsePick, pickPasses, plain, sortBy, writePick, type SortOf, type ValuePick } from "@/lib/list-board"

// The standard table's filters, sort, address and view (spec #794, prototype
// v10): one set of rules per column type, beside the older per-page helpers in
// lib/list-board.ts, which go once the last page moves. Pure, so a page, the
// kit's table and the tests share it.
//
// A column's type picks its filter, its sort and its editor:
//   text    a tick-box list of its values with search (a ValuePick)
//   number  From and To boxes (a range), or an old link's list of values
//   date    a From–To calendar (a range of "YYYY-MM-DD")
//   class   chips, in the school's class order
//   choice  chips, in the column's own order

export type ColumnType = "text" | "number" | "date" | "class" | "choice"

/** A cell's saved value: text, a number, a day "YYYY-MM-DD", an option, or nothing. */
export type CellValue = string | number | null

/** A range as typed or picked; "" leaves that end open. Numbers are kept as typed. */
export type Range = { from: string; to: string }

/**
 * A column's filter. Text columns keep a pick; number columns a range, or the
 * pick an old link carried; date columns a range; class and choice columns the
 * options ticked, "" standing for no value.
 */
export type TableFilter = { pick: ValuePick } | { range: Range } | { options: string[] }

export type TableFilters = Readonly<Record<string, TableFilter>>

export type TableSort = SortOf<string>

export type BoardColumn<Row> = {
  /** The column's stable key, kept in the view cookie. */
  key: string
  type: ColumnType
  /** The saved value; filtering and sorting read only this, never a draft. */
  value: (row: Row) => CellValue
  /** Class and choice: the options in their order, which the sort follows. */
  options?: readonly string[]
  /** The value's place when sorting, if not the value itself (text sorts by its plain letters). */
  sortValue?: (row: Row) => string | number | null
  /** The filter's name in the address; the key when left out. */
  param?: string
  /** The column's name in the address's `sort`; the param when left out. */
  sortParam?: string
  /** Class and choice: each option's word in the address; "none" stands for no value. The option itself when left out. */
  codes?: Readonly<Record<string, string>>
  /**
   * Class and choice: the options ticked before anyone picks, such as every
   * status but Retired (#818). The address leaves them out, clearing the
   * list's filters goes back to them, and hiding the column keeps them. "All"
   * in the column's own filter takes them off, which the address says as `every`.
   */
  start?: readonly string[]
}

const NONE_CODE = "none"
/** In the address of a column with a `start`: no filter at all. */
const EVERY_CODE = "every"
const RANGE = ".."

// ---------- filters ----------

/** A typed range as the address reads it (ends in order), or null when it can't be read and so narrows nothing. The kit's From and To boxes compare it with what is typed. */
export function readRange(range: Range): Range | null {
  const text = `${range.from}${RANGE}${range.to}`
  return parseRange(text, "number") ?? parseRange(text, "date")
}

/** Whether something is typed in a range's boxes, read or not: the filter stays, so the boxes keep it. */
function rangeTyped(range: Range): boolean {
  return range.from !== "" || range.to !== ""
}

/** Whether a filter is kept: one that narrows, a pick, or a range whose boxes hold anything, so they aren't emptied mid-typing. */
function filterKept(filter: TableFilter | undefined): boolean {
  if (!filter) return false
  if ("pick" in filter) return true
  return "range" in filter ? rangeTyped(filter.range) : filterOn(filter)
}

/** Whether a filter narrows its column. A pick of nothing ticked does: it shows no rows. A range the address can't read doesn't. */
export function filterOn(filter: TableFilter | undefined): boolean {
  if (!filter) return false
  if ("pick" in filter) return true
  if ("range" in filter) return readRange(filter.range) !== null
  return filter.options.length > 0
}

/** The text a text column's list shows for a row, "" for no value. */
export function textOf(value: CellValue): string {
  return value === null ? "" : String(value)
}

function inRange(value: CellValue, typed: Range, type: ColumnType): boolean {
  // The address's rules, so a list reads the same before and after a reload: ends put in order, and a range it can't read narrows nothing.
  const range = readRange(typed)
  if (!range) return true
  if (value === null || value === "") return false
  if (type === "number") {
    const at = Number(value)
    const from = range.from === "" ? -Infinity : Number(range.from)
    const to = range.to === "" ? Infinity : Number(range.to)
    return at >= from && at <= to
  }
  const day = String(value)
  return (range.from === "" || day >= range.from) && (range.to === "" || day <= range.to)
}

/** Whether a row passes one column's filter. */
export function passesFilter<Row>(column: BoardColumn<Row>, row: Row, filter: TableFilter | undefined): boolean {
  if (!filterOn(filter) || !filter) return true
  const value = column.value(row)
  if ("pick" in filter) return pickPasses(filter.pick, textOf(value))
  if ("range" in filter) return inRange(value, filter.range, column.type)
  return filter.options.includes(value === null ? "" : String(value))
}

/** Whether a row passes every column's filter, leaving out `skip` (so a column's own list offers what the others leave). */
export function passesFilters<Row>(columns: readonly BoardColumn<Row>[], row: Row, filters: TableFilters, skip?: string): boolean {
  return columns.every((column) => column.key === skip || passesFilter(column, row, filters[column.key]))
}

/** The filters without one column's, as hiding a column leaves them. */
export function withoutFilter(filters: TableFilters, key: string): TableFilters {
  if (!(key in filters)) return filters
  const next = { ...filters }
  delete next[key]
  return next
}

/** Whether a column with a `start` still has it: the options it began with, in any order. */
export function atStart(column: { start?: readonly string[] }, filter: TableFilter | undefined): boolean {
  const { start } = column
  return !!start && !!filter && "options" in filter && filter.options.length === start.length && start.every((option) => filter.options.includes(option))
}

/** The filters with these columns' back where they began: a column's `start`, or no filter. The same object when nothing changes. */
export function resetFilters(columns: readonly { key: string; start?: readonly string[] }[], filters: TableFilters, keys: readonly string[]): TableFilters {
  return columns
    .filter((column) => keys.includes(column.key) && !atStart(column, filters[column.key]))
    .reduce((now, { key, start }) => (start ? { ...now, [key]: { options: [...start] } } : withoutFilter(now, key)), filters)
}

/** The filters with one column's set, or taken away when `filter` narrows nothing. */
export function withFilter(filters: TableFilters, key: string, filter: TableFilter | null): TableFilters {
  if (!filter || !filterKept(filter)) return withoutFilter(filters, key)
  return { ...filters, [key]: filter }
}

// ---------- sort ----------

/** A column's place for a row when sorting: options by their order, text by its plain letters, the rest as they are. */
export function sortValueOf<Row>(column: BoardColumn<Row>, row: Row): string | number | null {
  if (column.sortValue) return column.sortValue(row)
  const value = column.value(row)
  if (value === null || value === "") return null
  if (column.type === "class" || column.type === "choice") {
    const at = column.options?.indexOf(String(value)) ?? -1
    return at === -1 ? String(value) : at
  }
  if (column.type === "text") return plain(String(value)).trim()
  return value
}

/** The rows in the sort's order; with no sort, or a sort on no column, the page's own order (`own`). Empty values go last. */
export function sortTable<Row>(rows: readonly Row[], columns: readonly BoardColumn<Row>[], sort: TableSort | null, own: (a: Row, b: Row) => number): Row[] {
  const column = sort ? columns.find((each) => each.key === sort.key) : undefined
  if (!sort || !column) return [...rows].sort(own)
  return sortBy(rows, sort, { [sort.key]: (row: Row) => sortValueOf(column, row) }, own)
}

// ---------- the address ----------

type Params = {
  get(name: string): string | null
  getAll(name: string): string[]
}

const paramOf = (column: { key: string; param?: string }) => column.param ?? column.key
const sortParamOf = (column: { key: string; param?: string; sortParam?: string }) => column.sortParam ?? paramOf(column)
const NUMBER = /^-?\d{1,9}(\.\d{1,4})?$/

function parseRange(text: string, type: "number" | "date"): Range | null {
  const end = (part: string) => (part === "" || (type === "date" ? DAY.test(part) : NUMBER.test(part)) ? part : null)
  const at = text.indexOf(RANGE)
  const from = end(at === -1 ? text : text.slice(0, at))
  const to = end(at === -1 ? text : text.slice(at + RANGE.length))
  if (from === null || to === null || (from === "" && to === "")) return null
  if (from !== "" && to !== "" && (type === "number" ? Number(from) > Number(to) : from > to)) return { from: to, to: from }
  return { from, to }
}

/** The longest choice that still fits three chips across in a cell's editor. */
const THREE_ACROSS_LETTERS = 10

/** The longest choice that still fits three chips across in the Filter menu ("No result yet"). */
const MENU_THREE_ACROSS_LETTERS = 13

/** The longest choice that still fits two small select chips across; a longer one takes the whole row ("Declined and Inactive"). */
export const TWO_ACROSS_LETTERS = 16

/**
 * Whether a column's small select chips sit two across: four or fewer
 * choices, or a choice too long for three across ("Declined and Inactive").
 * A class column stays three across. `labels` are the chips' words, the
 * None chip included.
 */
export function chipsTwoAcross(type: BoardColumn<unknown>["type"], labels: readonly string[]): boolean {
  return type !== "class" && (labels.length <= 4 || labels.some((label) => label.length > THREE_ACROSS_LETTERS))
}

/**
 * Whether a column's chips in the Filter menu, All before them, sit two
 * across: three choices or fewer, or a choice too long for three across that
 * fits two ("Email to confirm"). A longer one takes a whole row, so it leaves
 * the others as they are. A class column stays three across. `labels` are the
 * chips' words, the chip for no value included and All left out.
 */
export function filterChipsTwoAcross(type: BoardColumn<unknown>["type"], labels: readonly string[]): boolean {
  const needsHalf = (label: string) => label.length > MENU_THREE_ACROSS_LETTERS && label.length <= TWO_ACROSS_LETTERS
  return type !== "class" && (labels.length <= 3 || labels.some(needsHalf))
}

/**
 * Whether a column's filter takes one value at a time: a choice between two,
 * such as Day or Boarding. A choice for no value ("Waiting for a stream")
 * makes a third, so two of them can be ticked together.
 */
export function takesOneValue(column: { type: ColumnType; options?: readonly string[]; noneOption?: string }): boolean {
  return column.type === "choice" && column.options?.length === 2 && !column.noneOption
}

function writeRange(range: Range): string {
  return range.from === range.to ? range.from : `${range.from}${RANGE}${range.to}`
}

/**
 * One column's filter from the address, or undefined. A range reads as
 * `from..to`, `from..` or `..to`, and one value as from it to itself, so an
 * old `date=2026-09-25` reads as that day, and `score=50` as 50 to 50. An
 * old number column's list of values (`sn=12&sn=14`, `sn-not`, `sn-none`)
 * keeps its pick.
 */
export function parseColumnFilter<Row>(params: Params, column: BoardColumn<Row>): TableFilter | undefined {
  const name = paramOf(column)
  if (column.type === "text") {
    const pick = parsePick(params, name)
    return pick ? { pick } : undefined
  }
  if (column.type === "date") {
    const range = parseRange(params.get(name) ?? "", "date")
    return range ? { range } : undefined
  }
  if (column.type === "number") {
    const all = params.getAll(name)
    // One value, or one range, reads as a range: a range of one value is written as that value.
    if (all.length === 1 && (all[0].includes(RANGE) || NUMBER.test(all[0]))) {
      const range = parseRange(all[0], "number")
      return range ? { range } : undefined
    }
    const pick = parsePick(params, name)
    return pick ? { pick } : undefined
  }
  const codes = column.codes ?? {}
  const optionOf = (code: string) => {
    if (code === NONE_CODE) return ""
    return column.options?.find((option) => (codes[option] ?? option) === code)
  }
  const options = (params.get(name) ?? "")
    .split(",")
    .map(optionOf)
    .filter((option): option is string => option !== undefined)
  const wanted = [...new Set(options)]
  if (wanted.length) return { options: wanted }
  return column.start && params.get(name) !== EVERY_CODE ? { options: [...column.start] } : undefined
}

/** One column's filter into the address. */
export function writeColumnFilter<Row>(params: URLSearchParams, column: BoardColumn<Row>, filter: TableFilter | undefined): void {
  const name = paramOf(column)
  if (atStart(column, filter)) return
  if (!filter) {
    if (column.start) params.set(name, EVERY_CODE)
    return
  }
  if ("pick" in filter) return writePick(params, name, filter.pick)
  if ("range" in filter) {
    if (filterOn(filter)) params.set(name, writeRange(filter.range))
    return
  }
  if (!filter.options.length) return
  const codes = column.codes ?? {}
  const order = column.options ?? []
  const ordered = [...filter.options].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : order.indexOf(a) - order.indexOf(b)))
  params.set(name, ordered.map((option) => (option === "" ? NONE_CODE : (codes[option] ?? option))).join(","))
}

export type TableAddress = { filters: TableFilters; sort: TableSort | null }

/** The filters and sort the address asks of a table; anything unreadable means none. */
export function parseTableAddress<Row>(params: Params, columns: readonly BoardColumn<Row>[]): TableAddress {
  const filters: Record<string, TableFilter> = {}
  for (const column of columns) {
    const filter = parseColumnFilter(params, column)
    if (filter) filters[column.key] = filter
  }
  const sortName = params.get("sort")
  const dir = params.get("dir")
  const sorted = sortName ? columns.find((column) => sortParamOf(column) === sortName) : undefined
  return {
    filters,
    sort: sorted && (dir === "asc" || dir === "desc") ? { key: sorted.key, dir } : null,
  }
}

/** Writes a table's filters and sort into the address, in the columns' order. */
export function writeTableAddress<Row>(params: URLSearchParams, columns: readonly BoardColumn<Row>[], { filters, sort }: TableAddress): void {
  for (const column of columns) writeColumnFilter(params, column, filters[column.key])
  const sorted = sort ? columns.find((column) => column.key === sort.key) : undefined
  if (sort && sorted) {
    params.set("sort", sortParamOf(sorted))
    params.set("dir", sort.dir)
  }
}

// ---------- the view: which columns show, their order, their widths and the rows' height ----------

export type ViewColumn = {
  key: string
  /** Hidden until the person shows it in Change view. */
  hidden?: boolean
  /** Always shown, such as the student's name: Change view can't hide it. */
  always?: boolean
  /** The options its filter begins with (`BoardColumn`). */
  start?: readonly string[]
}

/** How one person keeps a table on their computer. */
export type TableView = {
  hidden: ReadonlySet<string>
  /** Every column's key, in the order they stand. */
  order: readonly string[]
  /** The widths set by dragging, in px; a column left out keeps its fit width. */
  widths: Readonly<Record<string, number>>
  /** The height of every row, in px. */
  rowHeight: number
}

/** The rows' height to start with, and how far it can be dragged. */
export const ROW_HEIGHT = 42
export const ROW_HEIGHT_BOUNDS = { min: 30, max: 120 } as const
/** The narrowest a column can be dragged, and the widest a saved view may ask for. */
export const COLUMN_WIDTH_BOUNDS = { min: 56, max: 2000 } as const

const VIEW_KEY = /^[a-z][a-z0-9_]{0,39}$/
const VIEW_MOST = 60
const PIXELS = /^\d{1,4}$/

const inBounds = (value: number, { min, max }: { min: number; max: number }) => value >= min && value <= max
const within = (value: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, value))

/** A column's width in px, kept within what a drag allows. */
export const boundWidth = (width: number) => within(Math.round(width), COLUMN_WIDTH_BOUNDS)
/** The rows' height in px, kept within what a drag allows. */
export const boundRowHeight = (height: number) => within(Math.round(height), ROW_HEIGHT_BOUNDS)

/** The view a table starts with, and Default view goes back to. */
export function defaultView(columns: readonly ViewColumn[]): TableView {
  return {
    hidden: new Set(columns.filter((column) => column.hidden && !column.always).map((column) => column.key)),
    order: columns.map((column) => column.key),
    widths: {},
    rowHeight: ROW_HEIGHT,
  }
}

/**
 * The view kept in the cookie: what differs from the defaults, by column key,
 * in parts joined by "|". First the columns hidden (`-key`) and shown
 * (`+key`), joined by dots, which is all an older cookie holds; then the
 * widths (`w:sn=64.class=120`), the order (`o:sn.class.student`) and the
 * rows' height (`h:48`). Unknown keys, an always-shown column hidden and
 * anything unreadable or out of bounds are ignored, and a column the order doesn't name
 * stands after the one before it in the usual order.
 */
export function parseView(value: string | undefined, columns: readonly ViewColumn[]): TableView {
  const view = defaultView(columns)
  const [shown = "", ...rest] = (value ?? "").split("|")
  const known = (key: string) => (VIEW_KEY.test(key) ? columns.find((each) => each.key === key) : undefined)
  const part = (name: string) =>
    rest
      .find((each) => each.startsWith(`${name}:`))
      ?.slice(name.length + 1)
      .split(".")
      .slice(0, VIEW_MOST) ?? []

  const hidden = new Set(view.hidden)
  for (const token of shown.split(".").slice(0, VIEW_MOST)) {
    const column = known(token.slice(1))
    if (!column || column.always) continue
    if (token[0] === "-") hidden.add(column.key)
    else if (token[0] === "+") hidden.delete(column.key)
  }

  const widths: Record<string, number> = {}
  for (const token of part("w")) {
    const [key, pixels = ""] = token.split("=")
    if (known(key) && PIXELS.test(pixels) && inBounds(Number(pixels), COLUMN_WIDTH_BOUNDS)) widths[key] = Number(pixels)
  }

  const order = [...new Set(part("o").filter(known))]
  if (order.length > 0) {
    columns.forEach((column, at) => {
      if (order.includes(column.key)) return
      const before = columns[at - 1]?.key
      order.splice(before ? order.indexOf(before) + 1 : 0, 0, column.key)
    })
  }

  const [height = ""] = part("h")
  return {
    hidden,
    order: order.length ? order : view.order,
    widths,
    rowHeight: PIXELS.test(height) && inBounds(Number(height), ROW_HEIGHT_BOUNDS) ? Number(height) : ROW_HEIGHT,
  }
}

/** The view cookie's value, or null when the view is the default (the cookie then goes). */
export function writeView(view: TableView, columns: readonly ViewColumn[]): string | null {
  const tokens: string[] = []
  for (const column of columns) {
    if (column.always) continue
    const isHidden = view.hidden.has(column.key)
    if (isHidden && !column.hidden) tokens.push(`-${column.key}`)
    if (!isHidden && column.hidden) tokens.push(`+${column.key}`)
  }
  const widths = columns.filter((column) => view.widths[column.key] !== undefined).map((column) => `${column.key}=${view.widths[column.key]}`)
  const parts = [tokens.join(".")]
  if (widths.length) parts.push(`w:${widths.join(".")}`)
  if (columns.some((column, at) => view.order[at] !== column.key)) parts.push(`o:${view.order.join(".")}`)
  if (view.rowHeight !== ROW_HEIGHT) parts.push(`h:${view.rowHeight}`)
  return parts.length > 1 || tokens.length ? parts.join("|") : null
}

/** Whether the view is the default: columns, order, widths and the rows' height. */
export function isDefaultView(view: TableView, columns: readonly ViewColumn[]): boolean {
  return writeView(view, columns) === null
}

/** The columns in the view's order. */
export function inViewOrder<Column extends { key: string }>(columns: readonly Column[], order: readonly string[]): Column[] {
  return [...columns].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
}

/** The order with one column moved to stand before another, or last. */
export function moveColumn(order: readonly string[], key: string, before: string | null): string[] {
  const next = order.filter((each) => each !== key)
  const at = before === null ? -1 : next.indexOf(before)
  next.splice(at === -1 ? next.length : at, 0, key)
  return next
}

/**
 * The keys of the columns on show: those the view doesn't hide, and for this
 * visit any hidden column the address filters or sorts on, so a shared link
 * still makes sense. A column at its `start` isn't filtered by the address;
 * one with its `start` taken off is. The saved view doesn't change.
 */
export function shownColumns(columns: readonly ViewColumn[], hidden: ReadonlySet<string>, { filters, sort }: TableAddress): string[] {
  const asked = (column: ViewColumn) => (column.start ? !atStart(column, filters[column.key]) : filterKept(filters[column.key]))
  return columns
    .filter((column) => column.always || !hidden.has(column.key) || asked(column) || sort?.key === column.key)
    .map((column) => column.key)
}

/** The address once a column is hidden: its filter and its sort go with it. */
export function hideColumn(address: TableAddress, key: string): TableAddress {
  return {
    filters: withoutFilter(address.filters, key),
    sort: address.sort?.key === key ? null : address.sort,
  }
}
