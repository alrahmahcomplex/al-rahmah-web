import { DEFAULT_ROWS } from "@/components/kit/rows"

// The standard list page's rules (Interviews, v0.187.0; Applicants): search
// as you type, sort by a column, pages, and the address. Pure, so each page's
// board and its tests share one set of rules.

// ---------- search ----------

// Lower case without accents, so "amina" finds "AMINA" and "Amína".
export function plain(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

/** The words typed, as the search compares them. */
export function searchTerms(q: string): string[] {
  return plain(q).split(/[\s,]+/).filter(Boolean)
}

const digitsOf = (text: string) => text.replace(/\D/g, "").replace(/^0+/, "")

// Where each word of a name starts and ends.
function nameWords(name: string): { start: number; word: string }[] {
  const words: { start: number; word: string }[] = []
  for (const match of name.matchAll(/\S+/g)) words.push({ start: match.index, word: plain(match[0]) })
  return words
}

/** Whether a typed word starts a word of the name: "ali" finds Ally but not Khalid. */
export function startsNameWord(name: string, term: string): boolean {
  return nameWords(name).some(({ word }) => word.startsWith(term))
}

// Digits alone match the start of the number ("142" finds ADMSN-00142, not
// ADMSN-00420); with letters, the whole Admission Number as typed.
export function matchesAdmission(admissionNumber: string, term: string): boolean {
  if (/[a-z]/.test(term)) return plain(admissionNumber).includes(term)
  const digits = digitsOf(term)
  return digits !== "" && digitsOf(admissionNumber).startsWith(digits)
}

/** Whether every word typed is the start of a part of the name, in any order, or part of the Admission Number. */
export function matchesNameOrAdmission(row: { studentName: string; admissionNumber: string }, terms: readonly string[]): boolean {
  return terms.every((term) => startsNameWord(row.studentName, term) || matchesAdmission(row.admissionNumber, term))
}

/** The stretches of a name the search matched: the longest typed start of each word. */
export function nameMarks(name: string, terms: readonly string[]): [number, number][] {
  if (terms.length === 0) return []
  return nameWords(name).flatMap(({ start, word }) => {
    const longest = Math.max(0, ...terms.filter((term) => word.startsWith(term)).map((term) => term.length))
    return longest > 0 ? [[start, start + longest] as [number, number]] : []
  })
}

/** The stretch of an Admission Number the search matched: the typed digits at the start of its number. */
export function admissionMarks(admissionNumber: string, terms: readonly string[]): [number, number][] {
  const number = admissionNumber.match(/[1-9]\d*$/)
  if (!number || number.index === undefined) return []
  const typed = terms.map(digitsOf).filter((digits) => digits !== "" && number[0].startsWith(digits))
  if (typed.length === 0) return []
  const longest = Math.max(...typed.map((digits) => digits.length))
  return [[number.index, number.index + longest]]
}

// ---------- sort ----------

export type SortOf<Key extends string> = { key: Key; dir: "asc" | "desc" }

/** A column's next sort when its arrows are pressed: lowest first, highest first, then the page's own order. */
export function nextSort<Key extends string>(current: SortOf<Key> | null, key: Key): SortOf<Key> | null {
  if (!current || current.key !== key) return { key, dir: "asc" }
  return current.dir === "asc" ? { key, dir: "desc" } : null
}

/**
 * The rows in a column's order, `value` giving each row's place; ties, and
 * the page's own order with no sort, follow `own`. Empty values go last either way.
 */
export function sortBy<Row, Key extends string>(
  rows: readonly Row[],
  sort: SortOf<Key> | null,
  values: Record<Key, (row: Row) => string | number | null>,
  own: (a: Row, b: Row) => number,
): Row[] {
  if (!sort) return [...rows].sort(own)
  const value = values[sort.key]
  const sign = sort.dir === "asc" ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    if (x === null || y === null) return x === y ? own(a, b) : x === null ? 1 : -1
    if (x < y) return -sign
    if (x > y) return sign
    return own(a, b)
  })
}

// ---------- pages ----------

export function pageCount(total: number, perPage: number = DEFAULT_ROWS): number {
  return Math.max(1, Math.ceil(total / perPage))
}

/** The page asked for, kept within the list, and its rows. */
export function pageOf<Row>(rows: readonly Row[], page: number, perPage: number = DEFAULT_ROWS): { page: number; rows: Row[]; from: number } {
  const last = pageCount(rows.length, perPage)
  const at = Math.min(Math.max(1, page), last)
  const from = (at - 1) * perPage
  return { page: at, rows: rows.slice(from, from + perPage), from }
}

/** After the rows per page change, the page that holds the row that was first on screen, so it stays in view. */
export function pageKeeping(from: number, perPage: number): number {
  return Math.floor(Math.max(0, from) / perPage) + 1
}

/**
 * The page after a change to the list's address. A new search or filter
 * starts at the first page. Opening a row or sorting keeps the page. A change
 * that names its page, such as Next or a new rows per page, goes there.
 */
export function pageAfter(changes: { page?: number; open?: unknown; sort?: unknown }, current: number): number {
  return "page" in changes ? changes.page! : changes.open !== undefined || changes.sort !== undefined ? current : 1
}

// ---------- the address ----------

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** A page number from the address: 1 when missing or unreadable. */
export function parsePage(param: string | null): number {
  const page = Number(param)
  return Number.isInteger(page) && page > 1 && page <= 10_000 ? page : 1
}

/** The year in the address, or undefined when missing or unreadable. */
export function parseYear(param: string | string[] | undefined): number | undefined {
  const text = Array.isArray(param) ? param[0] : param
  if (!text || !/^\d{4}$/.test(text)) return undefined
  const year = Number(text)
  return year >= 2000 && year <= 2100 ? year : undefined
}

// ---------- a column's tick-box value list (#666 decisions 12 and 24) ----------

/**
 * A column's value-list filter: only `values` (keep), or every value but them.
 * The address writes whichever list is shorter, so unticking one name of 300
 * keeps a short address. A row with no value is "" in its column.
 */
export type ValuePick = { keep: boolean; values: string[] }

/** Whether a row's value passes the column's pick; null passes every value. */
export function pickPasses(pick: ValuePick | null, value: string): boolean {
  return pick === null || pick.values.includes(value) === pick.keep
}

/** The values a column's list offers: those of the rows the other filters leave, and every value the pick names, so a pick never drops out of its list. */
export function listedValues(values: Iterable<string>, pick: ValuePick | null): string[] {
  return [...new Set([...values, ...(pick?.values ?? [])])]
}

/** What the list shows ticked: null for every value. */
export function pickedValues(pick: ValuePick | null, listed: readonly string[]): string[] | null {
  if (pick === null) return null
  return pick.keep ? pick.values : listed.filter((value) => !pick.values.includes(value))
}

/**
 * The pick after the list changes (`picked` as the kit's ValueList gives it,
 * over `listed`). The choice of the shorter list is made over the column's
 * values in the whole year (`whole`), and a value the list didn't offer keeps
 * what the pick before (`before`) said of it, so both forms keep the same rows
 * once another filter or the search changes.
 */
export function pickFrom(
  picked: readonly string[] | null,
  listed: readonly string[],
  whole: readonly string[] = listed,
  before: ValuePick | null = null,
): ValuePick | null {
  if (picked === null) return null
  const every = [...new Set([...whole, ...listed])]
  const ticked = every.filter((value) => (listed.includes(value) ? picked.includes(value) : pickPasses(before, value)))
  const dropped = every.filter((value) => !ticked.includes(value))
  if (dropped.length === 0) return null
  return ticked.length <= dropped.length ? { keep: true, values: ticked } : { keep: false, values: dropped }
}

/**
 * What the "Filtered by" line says of a pick, after the column's name: the
 * one value, how many, every value but one or some, or none.
 */
export function pickWords(pick: ValuePick, listed: readonly string[], noun: string, show: (value: string) => string = (value) => value): string {
  const picked = pickedValues(pick, listed) ?? []
  if (picked.length === 0) return "none"
  if (pick.keep) return picked.length === 1 ? show(picked[0]) : `${picked.length} ${noun}`
  return pick.values.length === 1 ? `all but ${show(pick.values[0])}` : `all but ${pick.values.length}`
}

type PickParams = { getAll(name: string): string[] }

// A value read from the address is cut to this many letters, and a pick to this many values.
const PICK_TEXT = 120
const PICK_MOST = 1000

/**
 * A column's pick from the address: `name` repeated for each value kept,
 * `name-not` for each value left out, or `name-none` when nothing is ticked.
 */
export function parsePick(params: PickParams, name: string): ValuePick | null {
  const clean = (values: string[]) => [...new Set(values.map((value) => value.slice(0, PICK_TEXT)))].slice(0, PICK_MOST)
  const keep = params.getAll(name)
  if (keep.length > 0) return { keep: true, values: clean(keep) }
  if (params.getAll(`${name}-none`).length > 0) return { keep: true, values: [] }
  const drop = params.getAll(`${name}-not`)
  return drop.length > 0 ? { keep: false, values: clean(drop) } : null
}

/** Writes a column's pick into the address, in the order the values sort. */
export function writePick(params: URLSearchParams, name: string, pick: ValuePick | null): void {
  if (!pick) return
  if (pick.keep && pick.values.length === 0) return params.set(`${name}-none`, "1")
  for (const value of [...pick.values].sort()) params.append(pick.keep ? name : `${name}-not`, value)
}
