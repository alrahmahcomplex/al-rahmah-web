import type { CellGetter, DraftChange, RowDrafts } from "@/components/kit"
import type { LeadCellChange, LeadCellField } from "@/lib/services/lead-cells"
import type { CellValue } from "@/lib/table-board"

import { changesOf, DETAIL_FIELDS } from "../student-cells/cells"
import type { BoardRow, ColumnKey } from "./board"

export { movesSeats, shortStaffName } from "../student-cells/cells"

// The Interviews table's edit rules (spec #794, prototype v10), the page's
// own: the kit only calls them. Pure, so the table, the Save check and their
// tests share one set of rules. The database still judges every save.

/** The database's field for each column that can be changed in the table. The Student name saves from its own sheet. */
export const CELL_FIELDS: Partial<Record<ColumnKey, LeadCellField>> = {
  ...DETAIL_FIELDS,
  interviewed: "interviewed_on",
  result: "result",
  score: "score",
  fee: "interview_fee",
}

/** Any one of them lets a person change something in the table, or import a file into it. */
export const EDIT_PERMISSIONS = ["leads.edit", "interviews.record", "interview_payments.record"] as const

const FIRST_RESULT = "Pick a Result first. The date and score come with it."
const PAID = "A paid fee stays paid. Correct it on the record."

/** Why this row's cell can't be changed now, or null: Interviewed and Score come with a Result, and a paid fee stays paid. */
export function blockedWhy(key: string, row: BoardRow, get: CellGetter): string | null {
  if ((key === "interviewed" || key === "score") && !get("result")) return FIRST_RESULT
  if (key === "fee" && row.feeStatus === "Paid") return PAID
  return null
}

/** The days an Interviewed cell may take: from the day of registration to today. */
export function interviewedBounds(row: Pick<BoardRow, "registeredOn">, today: string): { min: string; max: string } {
  return { min: row.registeredOn, max: today }
}

/**
 * What is wrong with a changed row's cell, or null. Once a Result is drafted
 * the Score must be typed: 0 to 100, one decimal at most. A drafted
 * Interviewed stays between the day of registration and today.
 */
export function checkCell(row: BoardRow, key: string, get: CellGetter, today: string): string | null {
  if (key === "score") {
    const score = get("score")
    // A saved result and score, untouched, are as the record has them.
    if (row.result !== null && get("result") === row.result && score === row.score) return null
    if (!get("result")) return null
    if (score === null || score === "") return "Add the score."
    if (typeof score !== "number" || !(score >= 0 && score <= 100)) return "Between 0 and 100."
    if (Math.round(score * 10) !== score * 10) return "One decimal at most."
    return null
  }
  if (key === "interviewed") {
    const day = get("interviewed")
    if (typeof day !== "string" || day === row.interviewedOn) return null
    if (day > today) return "The interview date can’t be later than today."
    if (day < row.registeredOn) return "The interview date can’t be before the day the applicant was registered for interview."
  }
  return null
}

/**
 * The changes one brings. A first Result fills Interviewed with today (it can
 * be moved earlier) when it is empty; taking the first Result away takes the
 * date and score back. Resetting a saved Result empties its date and score
 * with it, and picking a Result again brings the saved ones back.
 */
export function afterEdit(row: BoardRow, key: string, to: CellValue, get: CellGetter, today: string): DraftChange[] {
  if (key !== "result") return []
  if (row.result !== null) {
    const both: DraftChange[] = [
      { id: row.id, key: "interviewed", from: row.interviewedOn, to: to ? row.interviewedOn : null },
      { id: row.id, key: "score", from: row.score, to: to ? row.score : null },
    ]
    return to ? both.filter((change) => get(change.key) === null) : both
  }
  if (to) return get("interviewed") ? [] : [{ id: row.id, key: "interviewed", from: row.interviewedOn, to: today }]
  return [
    { id: row.id, key: "interviewed", from: row.interviewedOn, to: row.interviewedOn },
    { id: row.id, key: "score", from: row.score, to: row.score },
  ]
}

/** What a pick asks before it is kept: taking a saved Result back, which may have gone to the parent. Null for every other pick. */
export function askFirst(key: string, row: Pick<BoardRow, "result">, to: CellValue, get: CellGetter): { title: string; yes: string; no: string } | null {
  if (key !== "result" || to || row.result === null || !get("result")) return null
  return {
    title: "This student already has a recorded result, and it may have been sent to the parent. Do you still want to reset the result?",
    yes: "Yes, reset the result",
    no: "No, don’t reset the result",
  }
}

/** A row's changes as the database takes them, leaving out the cells in `skip` (refused ones, which wait until they are changed again). */
export function cellChanges(drafts: RowDrafts, skip?: ReadonlySet<string>): LeadCellChange[] {
  return changesOf(CELL_FIELDS, drafts, skip)
}

/** The column of a database field. */
export function columnOfField(field: LeadCellField): ColumnKey {
  return (Object.keys(CELL_FIELDS) as ColumnKey[]).find((key) => CELL_FIELDS[key] === field)!
}
