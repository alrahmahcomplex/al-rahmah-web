import { formatDate } from "@/lib/school-calendar"
import type { RecordResultError } from "@/lib/services/interviews"
import type { LeadCellField } from "@/lib/services/lead-cells"

import { feeOutcome, recordOutcome } from "../applicants/[id]/interview-outcome"
import { isDetail, type CellResult, type CheckRead, type RefusedCell } from "../student-cells/cells"
import { cellRefusalText, detailWarning, outOfSightText } from "../student-cells/words"
import type { BoardRow, ColumnKey } from "./board"
import { COLUMN_LABELS, NONE_WORDS } from "./column-words"
import { columnOfField } from "./rules"

export { savedText } from "../_table/table-edits"
export { changedWhen } from "../student-cells/words"

// What the Interviews table's edit mode says of its own cells (prototype
// v10): the result, score, date and fee. What it says of a student's Class,
// Day or boarding and Gender is shared with Applicants (student-cells/words.ts).
// Pure, so it is tested alone.

/** A column's value as words, for a refused cell. */
export function shownValue(key: ColumnKey, value: unknown): string {
  if (value === null || value === undefined || value === "") return NONE_WORDS[key] ?? "–"
  if (key === "interviewed" || key === "registered") return formatDate(String(value))
  if (key === "score") return `${value}%`
  return String(value)
}

const sentLine = (sentOn: string) => `The result was sent on ${formatDate(sentOn)}. It shows as not sent until you send it again.`

/** What else a change does, on its orange line in the Save check, or null: a detail's own, or a sent result that shows as not sent once it changes. */
export function changeWarning(
  row: BoardRow,
  key: ColumnKey,
  to: unknown,
  { read, drafted }: { read: CheckRead | undefined; drafted: ReadonlySet<string> },
): string | null {
  if (isDetail(key)) return detailWarning(row, key, to, { read, drafted })
  if (key === "result" && row.sentOn) return sentLine(row.sentOn)
  if (key === "score" && row.sentOn && !drafted.has("result")) return sentLine(row.sentOn)
  return null
}

const INTERVIEW_FIELDS: readonly LeadCellField[] = ["interviewed_on", "result", "score"]
const groupOf = (field: LeadCellField) => (INTERVIEW_FIELDS.includes(field) ? "interview" : field)

/** Why a save refused a cell, in red under it. `cells` are the student's other answers, for a refusal shared with a partner. */
export function refusalText(cell: RefusedCell, cells: readonly CellResult[], today?: string): string {
  const outcome = INTERVIEW_FIELDS.includes(cell.field) ? recordOutcome : cell.field === "interview_fee" ? feeOutcome : null
  if (outcome && cell.code === "closed") return outcome("lead_closed").message
  if (outcome && cell.code === "not_permitted") return outcome("forbidden").message
  if (outcome === feeOutcome && cell.code === "invalid" && cell.reason === "no_change") return feeOutcome("no_change").message
  if (outcome === recordOutcome && cell.code === "invalid") {
    const reasons: readonly string[] = ["incomplete", "score_out_of_range", "score_too_precise", "date_in_future", "date_before_registration"]
    if (cell.reason && reasons.includes(cell.reason)) return recordOutcome(cell.reason as RecordResultError).message
  }
  if (cell.code === "partner_refused") {
    const partner = cells.find(
      (other) => other.field !== cell.field && other.outcome === "refused" && other.code !== "partner_refused" && groupOf(other.field) === groupOf(cell.field),
    )
    if (partner) return `Not saved. It saves together with ${COLUMN_LABELS[columnOfField(partner.field)]}.`
  }
  return cellRefusalText(cell, (value) => shownValue(columnOfField(cell.field), value), today)
}

/** A student whose row leaves the list as the page reads again, said in the toast since no cell is left to say it. */
export function goneText(name: string, reason: "no_access" | "not_found"): string {
  return reason === "no_access" ? outOfSightText(name) : `${name.toUpperCase()}’s interview could not be found.`
}
