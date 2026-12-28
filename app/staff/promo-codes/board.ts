import { DEFAULT_ROWS, type RowsPerPage } from "@/components/kit/rows"
import { tzs } from "@/lib/format"
import { startsNameWord } from "@/lib/list-board"
import type { PromoCode, PromoEffectiveState } from "@/lib/services/promo-codes"
import { codeStart } from "@/lib/staff-search"
import { EMPTY_TABLE, tableQuery, type PageColumn, type TablePage, type TableState } from "@/lib/table-page"

import { INTERVIEW_FEE } from "../agents/discount-outcome"
import { promoStateChip } from "./messages"

// The Promo codes list on the standard table (#817): its columns, search and
// order, shared by the screen, the files and the printed page. Pure, so the
// server, the browser and the tests share one set of rules.

/** A Promo code, and its place in the list as the database orders it: Active first, then the newest. */
export type PromoRow = PromoCode & { place: number }

export const promoRows = (codes: readonly PromoCode[]): PromoRow[] => codes.map((promo, place) => ({ ...promo, place }))

export type PromoColumnKey = "code" | "name" | "note" | "discount" | "fee" | "last_day" | "status" | "students"

const STATES: readonly PromoEffectiveState[] = ["active", "paused", "expired", "ended"]
const stateLabel = (state: PromoEffectiveState) => promoStateChip(state).label

const shillings = (value: string | number) => tzs(Number(value))

// In the order the table shows them. Each key is kept in the view cookie and
// in the export record (record_table_export), so it never changes.
export const PROMO_COLUMNS: readonly PageColumn<PromoRow, PromoColumnKey>[] = [
  { key: "code", label: "Code", type: "text", value: (row) => row.code, noun: "codes", always: true },
  { key: "name", label: "Name", type: "text", value: (row) => row.name, noun: "names" },
  { key: "note", label: "Note", type: "text", value: (row) => row.note, noun: "notes", noneLabel: "–" },
  { key: "discount", label: "Interview discount", type: "number", value: (row) => row.amount, written: shillings },
  { key: "fee", label: "Fee after discount", type: "number", value: (row) => INTERVIEW_FEE - row.amount, written: shillings },
  { key: "last_day", label: "Last day", type: "date", value: (row) => row.endsOn, noneLabel: "No end date" },
  {
    key: "status",
    label: "Status",
    type: "choice",
    value: (row) => stateLabel(row.effectiveState),
    options: STATES.map(stateLabel),
    codes: Object.fromEntries(STATES.map((state) => [stateLabel(state), state])),
  },
  { key: "students", label: "Students", type: "number", value: (row) => row.studentCount },
]

/** The Promo codes columns' names, by key, for the Activity log. */
export const PROMO_COLUMN_LABELS: Readonly<Record<string, string>> = Object.fromEntries(PROMO_COLUMNS.map(({ key, label }) => [key, label]))

// The search splits what is typed at spaces and commas (searchTerms). A code
// may hold a comma, and one typed with spaces is saved without them, so the
// words are also read joined up as one code, commas left out on both sides.
const startsCode = (code: string, typed: string) => codeStart(code.replaceAll(",", ""), typed)
const isWholeCode = (code: string, terms: readonly string[]) => startsCode(code, terms.join(""))

/** Whether what was typed, or a word of it, starts the code, with or without its hyphen, as in the top bar's search. */
export const codeMatches = (code: string, terms: readonly string[]): boolean =>
  isWholeCode(code, terms) || terms.some((term) => startsCode(code, term))

/** The page as the standard table's shared parts take it (lib/table-page.ts, app/staff/_table). */
export const PROMO_TABLE: TablePage<PromoRow, PromoColumnKey> = {
  key: "promo-codes",
  title: "Promo codes",
  nouns: ["Promo code", "Promo codes"],
  columns: PROMO_COLUMNS,
  // What was typed starts the code, or every word of it starts the code or a word of the name.
  matches: (row, terms) =>
    isWholeCode(row.code, terms) || terms.every((term) => startsCode(row.code, term) || startsNameWord(row.name, term)),
  order: (a, b) => a.place - b.place,
}

/** The Promo codes address for a list. */
export function promoCodesHref(state: TableState = EMPTY_TABLE, remembered: RowsPerPage | null = DEFAULT_ROWS): string {
  const query = tableQuery(PROMO_TABLE, state, remembered).toString()
  return `/staff/promo-codes${query ? `?${query}` : ""}`
}
