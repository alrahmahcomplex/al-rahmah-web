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
