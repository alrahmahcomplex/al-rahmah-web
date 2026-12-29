import type { CellGetter, RowDrafts } from "@/components/kit"
import { tzs } from "@/lib/format"
import { formatDate } from "@/lib/school-calendar"
import type { PromoCellChange, PromoCellField, PromoCellOutcome } from "@/lib/services/promo-cells"

import { staleText } from "../_table/changed-cell"
import type { ChangeNote, RowAnswer } from "../_table/table-edits"
import { AMOUNT_HINT, IMPACT_LOST, impactSummary, parseAmount } from "../agents/discount-outcome"
import type { PromoRow } from "./board"
import { NAME_MISSING, PROMO_NAME_MAX, PROMO_NOTE_MAX, promoRefusal } from "./messages"

// The Promo codes table's edit rules and words (#823), the page's own: what
// a cell takes, what the Save check adds and why a save refused a cell. The
// words are the Promo code sheet's. Pure, so it is tested alone. The database
// judges every save again (save_promo_cells).

/** The database's field of each column that can be changed. */
export const CELL_FIELDS = { name: "name", note: "note", discount: "amount", last_day: "ends_on" } as const satisfies Record<string, PromoCellField>
export type EditKey = keyof typeof CELL_FIELDS
export const isEditKey = (key: string): key is EditKey => key in CELL_FIELDS

/** What needs the Save check's reason, as in the sheet: a new amount or last day. */
const NEEDS_REASON: readonly string[] = ["discount", "last_day"]

const ENDED = promoRefusal("ended").message
/** A last day that has passed. The sheet's words offer to leave it empty, which the table's calendar can't. */
const DAY_PASSED = "Today or later."

/** A name as the sheet saves it: the case as typed, single spaces. */
export const parseName = (typed: string): string | null => typed.trim().replace(/\s+/g, " ") || null
/** A note as the sheet saves it; an empty one is none. */
export const parseNote = (typed: string): string | null => typed.trim() || null

/** What is wrong with a changed row's cell, in the sheet's words, or null. */
export function checkCell(row: PromoRow, key: string, get: CellGetter, today: string): string | null {
  const value = get(key)
  const text = value === null ? "" : String(value)
  const length = Array.from(text).length
  switch (key) {
    case "name":
      if (length === 0) return NAME_MISSING
      return length <= PROMO_NAME_MAX ? null : promoRefusal("invalid-name").message
    case "note":
      return length <= PROMO_NOTE_MAX ? null : promoRefusal("invalid-note").message
    case "discount":
      return parseAmount(text) === null ? AMOUNT_HINT : null
    case "last_day":
      // An Expired code keeps its day; a new one is today or later.
      return value === row.endsOn || value === null || text >= today ? null : DAY_PASSED
    default:
      return null
  }
}

/** Why this row's cell can't be changed now, or null: an Ended code never changes. */
export const blockedWhy = (row: PromoRow): string | null => (row.state === "ended" ? ENDED : null)

/**
 * What else a change does, on its orange line, and whether it needs the
 * reason. `fees`: how many unpaid interview fees each code's new amount and
 * last day change together, so a code changing both says it once. A code left
 * out of it could not be read, and its line says so in the sheet's words.
 */
export function changeNote(row: PromoRow, key: string, changes: RowDrafts, fees: ReadonlyMap<string, number>): ChangeNote {
  if (!NEEDS_REASON.includes(key)) return {}
  if (key === "last_day" && changes.discount) return { needsReason: true }
  const count = fees.get(row.id)
  return { needsReason: true, warn: count === undefined ? IMPACT_LOST : count > 0 ? `${impactSummary(count)}.` : undefined }
}

// ---------- the save ----------

/** A row's changes as the database takes them. */
export function changesOf(drafts: RowDrafts): PromoCellChange[] {
  return Object.entries(drafts).flatMap(([key, { from, to }]) => (isEditKey(key) ? [{ field: CELL_FIELDS[key], from, to } as PromoCellChange] : []))
}

export type PromoSaveRow = { promoId: string; changes: PromoCellChange[] }

export type PromoRowOutcome =
  | { promoId: string; status: "done"; cells: PromoCellOutcome[] }
  // Refused whole: the code can't be found, or the role can't save.
  | { promoId: string; status: "refused"; reason: "not_found" | "forbidden" }
  // The budget ran out before this code, or the save failed for a moment.
  | { promoId: string; status: "not_tried" }

export type SavePromosOutcome = { ok: true; rows: PromoRowOutcome[] } | { ok: false; reason: "not_read" | "forbidden" | "signed_out" | "unavailable" }

const keyOf = (field: PromoCellField) => (Object.keys(CELL_FIELDS) as EditKey[]).find((key) => CELL_FIELDS[key] === field)!

/** A saved value as its cell says it. */
function shown(field: PromoCellField, value: unknown): string {
  if (field === "amount") return tzs(Number(value))
  if (field === "ends_on") return value ? formatDate(String(value)) : "No end date"
  return String(value ?? "–")
}

type RefusedCell = Extract<PromoCellOutcome, { outcome: "refused" }>

/** Why a save refused a cell, in red under it. */
export function refusalText(cell: RefusedCell, today?: string): string {
  switch (cell.code) {
    case "stale":
      return staleText({ changedBy: cell.changedBy, now: shown(cell.field, cell.now) }, today)
    case "ended":
      return ENDED
    case "promo":
      return cell.error === "invalid-ends-on" ? DAY_PASSED : promoRefusal(cell.error).message
    case "failed":
      return "Could not be saved. Try again in a moment."
  }
}

/** The save's answers as the table takes them: each cell under its column, each refusal in words. */
export function tableAnswers(rows: readonly PromoRowOutcome[]): RowAnswer[] {
  return rows.map((row): RowAnswer => {
    const id = row.promoId
    if (row.status === "not_tried") return { id, status: "not_tried" }
    if (row.status === "refused") {
      return row.reason === "forbidden"
        ? { id, status: "refused", why: promoRefusal("forbidden").message }
        : { id, status: "gone", say: promoRefusal("not-found").message }
    }
    // A moment's failure ("failed"): the change stays to save again.
    const answerOf = (cell: PromoCellOutcome) => (cell.outcome === "saved" ? "saved" : cell.code === "failed" ? "left" : { why: refusalText(cell) })
    return { id, status: "done", cells: Object.fromEntries(row.cells.map((cell) => [keyOf(cell.field), answerOf(cell)])) }
  })
}
