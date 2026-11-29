import { boxHyphenTwin, cleanDiscountCode } from "@/lib/discount-code-rules"

// The matching rules of the top bar search (prototype KiK2z8WYtqW3ujuhKijF5u
// v5), for the parts it matches in code rather than in the database: the
// Promo codes, the Fee schedule, the Seats and Staff and roles. Pure, so the
// search service, the top bar's marks and the tests share one set of rules.

export type Mark = [number, number]

// Lower case without accents, so "amina" finds "AMINA" and "Amína".
function plain(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

/** The words typed, as the search compares them: lower case, no accents, split at spaces and commas. */
export function searchWords(query: string): string[] {
  return plain(query).split(/[\s,]+/).filter(Boolean)
}

// Where each word of a text starts, and the word as the search compares it.
function textWords(text: string): { start: number; word: string }[] {
  return [...text.matchAll(/[^\s·,()]+/g)].map((match) => ({ start: match.index, word: plain(match[0]) }))
}

/** Whether every word typed starts a word of the text, in any order: "amina juma" finds "Juma Amina Said". */
export function wordsStart(text: string, words: readonly string[]): boolean {
  if (words.length === 0) return false
  const own = textWords(text)
  return words.every((typed) => own.some(({ word }) => word.startsWith(typed)))
}

/** The stretches of a text the words matched: the longest typed start of each of its words. */
export function wordMarks(text: string, words: readonly string[]): Mark[] {
  return textWords(text).flatMap(({ start, word }) => {
    const longest = Math.max(0, ...words.filter((typed) => word.startsWith(typed)).map((typed) => typed.length))
    return longest > 0 ? [[start, start + longest] as Mark] : []
  })
}

// Letters and digits only: "Form 1 A" is "form1a".
const squeezed = (text: string) => plain(text).replace(/[^a-z0-9]/g, "")

/** Whether the query, spaces and hyphens left out, starts the text: "form1" and "Form 1" both start "FORM 1". */
export function squeezedStart(text: string, query: string): boolean {
  const typed = squeezed(query)
  return typed !== "" && squeezed(text).startsWith(typed)
}

/**
 * Whether the query starts a code, whatever its case, spaces or hyphens:
 * "pta2027", "PTA 2027" and "pta-2027" all find PTA-2027. The code is read
 * as the database reads one (cleanDiscountCode), also across the hyphen the
 * Admission form's box adds (boxHyphenTwin).
 */
export function codeStart(code: string, query: string): boolean {
  const typed = cleanDiscountCode(query)
  if (typed === "") return false
  const twin = boxHyphenTwin(typed)
  const unhyphened = (text: string) => text.replaceAll("-", "")
  return [typed, twin].some((each) => each !== null && (code.startsWith(each) || unhyphened(code).startsWith(unhyphened(each))))
}

// ---------- Fee schedule and Seats ----------

const YEAR = /^2\d{3}$/

/** The years typed ("2027"), and the words left once they are taken out. */
export function splitYears(words: readonly string[]): { years: number[]; rest: string[] } {
  return { years: words.filter((word) => YEAR.test(word)).map(Number), rest: words.filter((word) => !YEAR.test(word)) }
}

/** A fee band's own name, as a person would type it: the Fee schedule's bands are Nursery, two Primary and Secondary. */
export const BAND_WORDS = { nursery: "Nursery", primary_lower: "Primary", primary_upper: "Primary", secondary: "Secondary" } as const

// Words that ask for the Fee schedule itself: "fee", "deposit", "instalment".
const FEE_WORDS = ["fee", "fees", "deposit", "instalment", "instalments", "school"]

/** Whether the words ask for fees in general: three letters or more of "fee", "deposit", "instalment" or "school". */
export function asksForFees(words: readonly string[]): boolean {
  return words.some((typed) => typed.length >= 3 && FEE_WORDS.some((word) => word.startsWith(typed)))
}

/** Whether the words ask for the children waiting for a stream: three letters or more of "waiting". */
export function asksForWaiting(words: readonly string[]): boolean {
  return words.some((typed) => typed.length >= 3 && "waiting".startsWith(typed))
}

/** The classes the words name, spaces left out: "form 1" is FORM 1, "form" every Form, "std" every Standard. */
export function namedClasses<C extends string>(classes: readonly C[], words: readonly string[]): C[] {
  const typed = words.join(" ")
  return typed === "" ? [] : classes.filter((each) => squeezedStart(each, typed))
}
