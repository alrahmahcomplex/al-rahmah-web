import { tzs } from "@/lib/format"
import { formatDate, tanzaniaClock, tanzaniaDayMonth, tanzaniaToday } from "@/lib/school-calendar"
import type { LeadCellField } from "@/lib/services/lead-cells"
import type { RecordResultError } from "@/lib/services/interviews"
import type { StudentGender } from "@/lib/services/leads"

import { feeOutcome, recordOutcome } from "../applicants/[id]/interview-outcome"
import { noLongerAssigned } from "../no-access/class-move"
import type { BoardRow, ColumnKey } from "./board"
import type { CellResult, CheckRead, RowSaveOutcome } from "./edit-actions"
import { columnOfField, shortStaffName } from "./rules"

// What the Interviews table's edit mode says (prototype v10): a value as a
// cell shows it, what else a change does in the Save check, why a save
// refused a cell, and the toast after a save. Pure, so it is tested alone.

const LABELS: Record<ColumnKey, string> = {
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
const NONE: Partial<Record<ColumnKey, string>> = { gender: "Not given", interviewed: "Not yet", result: "No result yet", score: "–" }

const plural = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`

/** A column's value as words, for the Save check and a refused cell. */
export function shownValue(key: ColumnKey, value: unknown): string {
  if (value === null || value === undefined || value === "") return NONE[key] ?? "–"
  if (key === "interviewed" || key === "registered") return formatDate(String(value))
  if (key === "score") return `${value}%`
  return String(value)
}

export function columnLabel(key: ColumnKey): string {
  return LABELS[key]
}

const seatName = (seat: NonNullable<CheckRead["seat"]>) => `${seat.className}${seat.label ? ` ${seat.label}` : ""}`
const sentLine = (sentOn: string) => `The result was sent on ${formatDate(sentOn)}. It shows as not sent until you send it again.`

/**
 * What else a change does, on its orange line in the Save check, or null:
 * the School fee and amounts, the stream seat given up and the assignee a
 * Class change removes, a Gender change leaving a Boys or Girls stream, and a
 * sent result that shows as not sent once it changes.
 */
export function changeWarning(
  row: BoardRow,
  key: ColumnKey,
  to: unknown,
  { read, drafted }: { read: CheckRead | undefined; drafted: ReadonlySet<string> },
): string | null {
  const fee = read?.fee ? `The school fee changes from ${tzs(read.fee.from)} to ${tzs(read.fee.to)}.` : ""
  if (key === "class") {
    const seat = read?.seat && read.seat.className === row.className ? ` The seat in ${seatName(read.seat)} is given up.` : ""
    return `${fee}${seat}${noLongerAssigned(read?.assigneeCleared)}`.trim() || null
  }
  // A Class change in the same row carries the fee line.
  if (key === "boarding") return drafted.has("class") ? null : fee || null
  if (key === "gender") {
    const seat = read?.seat
    const gender = to as StudentGender | null
    if (drafted.has("class") || !seat || seat.takes === "Mixed" || gender === null) return null
    const wanted = gender === "Boy" ? "Boys" : "Girls"
    if (seat.takes === wanted) return null
    return `Leaves stream ${seatName(seat)} (${seat.takes} only). The seat moves to a stream that takes ${wanted.toLowerCase()}.`
  }
  if (key === "result" && row.sentOn) return sentLine(row.sentOn)
  if (key === "score" && row.sentOn && !drafted.has("result")) return sentLine(row.sentOn)
  return null
}

/** When a cell was changed: "at 10:42" today, "on 21 Dec at 10:42" another day, in Tanzania. */
export function changedWhen(at: string, today: string = tanzaniaToday()): string {
  const day = tanzaniaToday(new Date(at))
  return day === today ? `at ${tanzaniaClock(at)}` : `on ${tanzaniaDayMonth(at)} at ${tanzaniaClock(at)}`
}

const INTERVIEW_FIELDS: readonly LeadCellField[] = ["interviewed_on", "result", "score"]
const groupOf = (field: LeadCellField) => (INTERVIEW_FIELDS.includes(field) ? "interview" : field)

/** Why a save refused a cell, in red under it. `cells` are the student's other answers, for a refusal shared with a partner. */
export function refusalText(cell: Extract<CellResult, { outcome: "refused" }>, cells: readonly CellResult[], today?: string): string {
  const onInterview = INTERVIEW_FIELDS.includes(cell.field)
  const onFee = cell.field === "interview_fee"
  const key = columnOfField(cell.field)
  switch (cell.code) {
    case "stale": {
      const now = "now" in cell && cell.now !== undefined ? ` It now says ${shownValue(key, cell.now)}.` : ""
      if (!cell.changedBy) return `Someone else changed this.${now}`
      const when = changedWhen(cell.changedBy.changedAt, today)
      return cell.changedBy.staffName ? `${shortStaffName(cell.changedBy.staffName)} changed this ${when}.${now}` : `This changed ${when}.${now}`
    }
    case "closed":
      if (onInterview) return recordOutcome("lead_closed").message
      if (onFee) return feeOutcome("lead_closed").message
      return "This application is closed, so it can’t be changed."
    case "not_permitted":
      if (onInterview) return recordOutcome("forbidden").message
      if (onFee) return feeOutcome("forbidden").message
      return "Your role can’t make this change."
    case "duplicate":
      return "This change would make the student a duplicate of another application."
    case "invalid": {
      if (onFee && cell.reason === "no_change") return feeOutcome("no_change").message
      const reasons: readonly string[] = ["incomplete", "score_out_of_range", "score_too_precise", "date_in_future", "date_before_registration"]
      if (onInterview && cell.reason && reasons.includes(cell.reason)) return recordOutcome(cell.reason as RecordResultError).message
      return "This value can’t be saved. Check it and try again."
    }
    case "partner_refused": {
      const partner = cells.find(
        (other) => other.field !== cell.field && other.outcome === "refused" && other.code !== "partner_refused" && groupOf(other.field) === groupOf(cell.field),
      )
      return partner ? `Not saved. It saves together with ${columnLabel(columnOfField(partner.field))}.` : "Not saved. Try again in a moment."
    }
    case "failed":
      return "Could not be saved. Try again in a moment."
  }
}

/** Why a whole student's save was refused, under each of its cells. */
export function rowRefusalText(reason: Extract<RowSaveOutcome, { status: "refused" }>["reason"]): string {
  switch (reason) {
    case "no_access":
      return "This student is now in a school you can’t see."
    case "not_found":
      return "This interview could not be found. Reload the page."
    case "forbidden":
      return "Your role can’t make this change."
    case "failed":
      return "Could not be saved. Try again in a moment."
  }
}

/** A student whose row leaves the list as the page reads again, said in the toast since no cell is left to say it. */
export function goneText(name: string, reason: "no_access" | "not_found"): string {
  return reason === "no_access" ? `${name.toUpperCase()} is now in a school you can’t see.` : `${name.toUpperCase()}’s interview could not be found.`
}

/** The toast after a save: "3 changes saved." or "2 changes saved. 1 refused.", and how many are left when time ran out. */
export function savedText({ saved, refused, left }: { saved: number; refused: number; left: number }): string {
  return `${plural(saved)} saved.${refused ? ` ${refused} refused.` : ""}${left ? ` ${left} left to save.` : ""}`
}

export function discardTitle(n: number): string {
  return `Discard ${plural(n)}?`
}

export function leaveTitle(n: number): string {
  return `Save your ${plural(n)}?`
}
