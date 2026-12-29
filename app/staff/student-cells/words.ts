import { tzs } from "@/lib/format"
import { tanzaniaClock, tanzaniaDayMonth, tanzaniaToday } from "@/lib/school-calendar"
import type { LeadClass, StudentGender } from "@/lib/services/leads"

import type { RowAnswer } from "../_table/table-edits"
import { noLongerAssigned } from "../no-access/class-move"
import { shortStaffName, type CellFields, type CellResult, type CheckRead, type DetailKey, type RefusedCell, type RowSaveOutcome } from "./cells"

// What a table says as it saves a student's cells (prototype v10; shared by
// Interviews and Applicants since #820): what else a change does, and why a
// save refused a cell. Pure, so it is tested alone.

const seatName = (seat: NonNullable<CheckRead["seat"]>) => `${seat.className}${seat.label ? ` ${seat.label}` : ""}`

/**
 * What else a Class, Day or boarding or Gender change does, on its orange line
 * in the Save check, or null: the School fee and amounts, the stream seat
 * given up and the assignee a Class change removes, and a Gender change
 * leaving a Boys or Girls stream.
 */
export function detailWarning(
  row: { className: LeadClass },
  key: DetailKey,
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
  const seat = read?.seat
  const gender = to as StudentGender | null
  if (drafted.has("class") || !seat || seat.takes === "Mixed" || gender === null) return null
  const wanted = gender === "Boy" ? "Boys" : "Girls"
  if (seat.takes === wanted) return null
  return `Leaves stream ${seatName(seat)} (${seat.takes} only). The seat moves to a stream that takes ${wanted.toLowerCase()}.`
}

/** Why the Enrollments table refuses a change that would end the student's enrolment (#827). */
export const ENDS_ENROLMENT = {
  class: "This class ends the enrolment. Change it on the record.",
  boarding: "Boarding ends the enrolment. Change it on the record.",
} as const

/** When a cell was changed: "at 10:42" today, "on 21 Dec at 10:42" another day, in Tanzania. */
export function changedWhen(at: string, today: string = tanzaniaToday()): string {
  const day = tanzaniaToday(new Date(at))
  return day === today ? `at ${tanzaniaClock(at)}` : `on ${tanzaniaDayMonth(at)} at ${tanzaniaClock(at)}`
}

/** Why a save refused a student's cell, in red under it. `shown` writes the value a colleague gave it. */
export function cellRefusalText(cell: RefusedCell, shown: (value: unknown) => string, today?: string): string {
  switch (cell.code) {
    case "stale": {
      const now = "now" in cell && cell.now !== undefined ? ` It now says ${shown(cell.now)}.` : ""
      if (!cell.changedBy) return `Someone else changed this.${now}`
      const when = changedWhen(cell.changedBy.changedAt, today)
      return cell.changedBy.staffName ? `${shortStaffName(cell.changedBy.staffName)} changed this ${when}.${now}` : `This changed ${when}.${now}`
    }
    case "closed":
      return "This application is closed, so it can’t be changed."
    case "not_permitted":
      return "Your role can’t make this change."
    case "duplicate":
      return "This change would make the student a duplicate of another application."
    case "invalid":
      return "This value can’t be saved. Check it and try again."
    case "ends_enrolment":
      return ENDS_ENROLMENT[cell.field === "class_name" ? "class" : "boarding"]
    case "partner_refused":
      return "Not saved. Try again in a moment."
    case "failed":
      return "Could not be saved. Try again in a moment."
  }
}

/** A student now in a school the person can't see, said in the toast since the row has left the list. */
export const outOfSightText = (name: string) => `${name.toUpperCase()} is now in a school you can’t see.`

/** The database's answers as the table takes them (table-edits.ts): each cell under its column, each refusal in the page's words. */
export function tableAnswers(
  rows: readonly RowSaveOutcome[],
  { fields, why, gone }: { fields: CellFields; why: (cell: RefusedCell, cells: readonly CellResult[]) => string; gone: (rowId: string, reason: "no_access" | "not_found") => string },
): RowAnswer[] {
  const keyOf = (field: string) => Object.keys(fields).find((key) => fields[key] === field)!
  return rows.map((row): RowAnswer => {
    const id = row.rowId
    if (row.status === "not_tried") return { id, status: "not_tried" }
    if (row.status === "refused") return row.reason === "forbidden" ? { id, status: "refused", why: "Your role can’t make this change." } : { id, status: "gone", say: gone(id, row.reason) }
    const answerOf = (cell: CellResult) => {
      if (cell.outcome === "saved") return "saved"
      // A moment's failure: the change stays to save again.
      if (cell.code === "failed") return "left"
      // Refused for what it does with the row's other change, so changing either sends it again.
      return cell.code === "partner_refused" || cell.code === "ends_enrolment" ? { why: why(cell, row.cells), partner: true as const } : { why: why(cell, row.cells) }
    }
    return { id, status: "done", cells: Object.fromEntries(row.cells.map((cell) => [keyOf(cell.field), answerOf(cell)])) }
  })
}
