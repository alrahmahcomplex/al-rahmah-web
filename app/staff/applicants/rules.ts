import type { CellGetter, RowDrafts, StandardColumn } from "@/components/kit"
import { addDays } from "@/components/kit/dates"
import { formatDate } from "@/lib/school-calendar"
import type { AssignableStaff } from "@/lib/services/applicant-assignees"
import type { LeadCellChange } from "@/lib/services/lead-cells"
import type { LeadClass } from "@/lib/services/leads"

import { changesOf, DETAIL_FIELDS, isDetail, type CellFields, type RefusedCell } from "../student-cells/cells"
import { cellRefusalText } from "../student-cells/words"
import { followUpOutcome } from "./[id]/follow-up-outcome"
import type { ApplicantRow, ColumnKey } from "./board"
import { NOT_ASSIGNABLE } from "./sheet-view"

// The Applicants table's own edit rules (#820, #821), beside the shared ones
// of a student's cells: who may change what, whom an applicant may be
// assigned to, and the days a follow-up may take. The words are the applicant
// sheet's and the record's. Pure. The database still judges every save.

/** The database's field for each column that can be changed in the table. The Student name saves from its own sheet. */
export const CELL_FIELDS = { ...DETAIL_FIELDS, assignee: "assignee", followup: "follow_up_on" } as const satisfies CellFields

/** What the person may change: a student's details (leads.edit), the assignee (leads.assign) and the follow-up's date (follow_ups.record). */
export type ApplicantEditRights = { details: boolean; assignee: boolean; followUp: boolean }

export function mayEdit(key: ColumnKey, rights: ApplicantEditRights): boolean {
  if (key === "student" || isDetail(key)) return rights.details
  if (key === "assignee") return rights.assignee
  return key === "followup" && rights.followUp
}

/** Why this row's cell can't be changed now, or null: a closed applicant keeps its assignee and follow-up, and a follow-up that couldn't be read isn't guessed at. */
export function blockedWhy(key: string, row: ApplicantRow): string | null {
  if (key !== "assignee" && key !== "followup") return null
  if (row.closed) return "This application is closed, so it can’t be changed."
  return key === "followup" && row.stepUnread ? "Some next steps could not be worked out. Try again in a moment." : null
}

/** The staff who may be assigned an applicant in this class: those whose role sees it (ADR 0011). */
export const staffSeeing = <Staff extends Pick<AssignableStaff, "classes">>(staff: readonly Staff[], className: LeadClass): Staff[] => staff.filter((each) => each.classes.includes(className))

/** The days a follow-up may be planned for: from today to a year ahead. */
export const followUpBounds = (today: string) => ({ min: today, max: addDays(today, 365) })

const refusedFollowUp = (field: "due_on" | "reason") => followUpOutcome({ kind: "invalid", field }, "change").message

/** What is wrong with a changed row's cell, or null: an assignee who can't see the class the row has now, or a follow-up's day out of its bounds. */
export function checkCell(row: ApplicantRow, key: string, get: CellGetter, { today, staff }: { today: string; staff: readonly AssignableStaff[] }): string | null {
  const now = get(key)
  if (key === "assignee") {
    if (now === null || now === (row.assignee?.id ?? null)) return null
    return staffSeeing(staff, get("class") as LeadClass).some((each) => each.id === now) ? null : NOT_ASSIGNABLE
  }
  if (key === "followup") {
    if (typeof now !== "string" || now === row.followUpOn) return null
    const { min, max } = followUpBounds(today)
    return now < min || now > max ? refusedFollowUp("due_on") : null
  }
  return null
}

/** Whether a change needs the Save check's reason: a follow-up's date that replaces an earlier one. A first date takes none, as on the record. */
export const needsReason = (key: string, changes: RowDrafts) => key === "followup" && changes.followup?.from !== null

/** A row's changes as the database takes them, the reason on the follow-up that replaces another. */
export function cellChanges(changes: RowDrafts, reason: string | null): LeadCellChange[] {
  return changesOf(CELL_FIELDS, changes).map((change) => (change.field === "follow_up_on" && needsReason("followup", changes) ? { ...change, reason } : change))
}

/** Whether a Class change's assignee line is left out: the same save picks someone else. */
export const picksAssignee = (changes: RowDrafts) => typeof changes.assignee?.to === "string"

const NONE_WORDS: Partial<Record<RefusedCell["field"], string>> = { gender: "Not given", assignee: "Not assigned", follow_up_on: "None" }

/** Why a save refused a cell, in red under it. */
export function refusalText(cell: RefusedCell, today?: string): string {
  if (cell.code === "invalid" && cell.reason === "not_assignable") return NOT_ASSIGNABLE
  if (cell.code === "invalid" && cell.field === "follow_up_on" && (cell.reason === "due_on" || cell.reason === "reason")) return refusedFollowUp(cell.reason)
  const shown = (value: unknown) => (value === null || value === undefined ? (NONE_WORDS[cell.field] ?? "–") : cell.field === "follow_up_on" ? formatDate(String(value)) : String(value))
  return cellRefusalText(cell, shown, today)
}

/**
 * The Assignee column's part of edit mode: its changes hold the staff
 * member's id, since two people can share a name, and its cells say the name.
 * The list still filters and sorts by name (board.ts).
 */
export function assigneeEditor(staff: readonly AssignableStaff[]): Pick<StandardColumn<ApplicantRow>, "value" | "words" | "optionLabel" | "editor" | "editNone"> {
  const names = new Map(staff.map((each) => [each.id, each.name]))
  return {
    value: (row) => row.assignee?.id ?? null,
    words: (row, value) => (value === null || value === "" ? "Not assigned" : ((value === row.assignee?.id ? row.assignee.name : names.get(String(value))) ?? "–")),
    optionLabel: (id) => names.get(id) ?? "–",
    editor: "chips",
    editNone: "Not assigned",
  }
}
