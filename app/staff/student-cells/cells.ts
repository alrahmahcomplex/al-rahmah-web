import type { RowDrafts } from "@/components/kit"
import type { CellRefusal, LeadCellChange, LeadCellField } from "@/lib/services/lead-cells"
import type { LeadClass, StudentGender } from "@/lib/services/leads"
import type { StreamTakes } from "@/lib/services/streams"

// A student's cells changed in a table (#799; shared by Interviews and
// Applicants since #820): the fields, and what a save sends and answers.
// Pure. The save itself is save.ts, the words are words.ts.

/** The database's field of each student column both tables have. The Student name saves from its own sheet. */
export const DETAIL_FIELDS = { class: "class_name", boarding: "day_or_boarding", gender: "gender" } as const satisfies Record<string, LeadCellField>
export type DetailKey = keyof typeof DETAIL_FIELDS

export const isDetail = (key: string): key is DetailKey => key in DETAIL_FIELDS

export type CellFields = Readonly<Partial<Record<string, LeadCellField>>>

/** A row's changes as the database takes them, by the table's `fields`, leaving out the cells in `skip`. */
export function changesOf(fields: CellFields, drafts: RowDrafts, skip: ReadonlySet<string> = new Set()): LeadCellChange[] {
  const out: LeadCellChange[] = []
  for (const [key, draft] of Object.entries(drafts)) {
    const field = fields[key]
    if (!field || skip.has(key)) continue
    out.push({ field, from: draft.from, to: draft.to } as LeadCellChange)
  }
  return out
}

/** Whether a student's changes move stream seats (Class, Day or boarding, Gender), so they save one student at a time. */
export function movesSeats(changes: readonly LeadCellChange[]): boolean {
  return changes.some((change) => change.field === "class_name" || change.field === "day_or_boarding" || change.field === "gender")
}

/** "ASHA M.": a staff member's first name and the first letter of their last, in capitals (prototype v10). */
export function shortStaffName(fullName: string): string {
  const words = fullName.trim().toUpperCase().split(/\s+/).filter(Boolean)
  if (words.length <= 1) return words[0] ?? ""
  return `${words[0]} ${words[words.length - 1][0]}.`
}

export type CellSaveRow = {
  // The row's key on the screen: the interview's id on Interviews, the student's on Applicants.
  rowId: string
  leadId: string
  // Null on a table with no interview cells.
  interviewId: string | null
  changes: LeadCellChange[]
}

export type CellResult =
  | { field: LeadCellField; outcome: "saved" }
  | {
      field: LeadCellField
      outcome: "refused"
      code: CellRefusal
      reason?: string
      // For stale: the value now, and who changed it when that can be read.
      now?: unknown
      changedBy?: { staffName: string | null; changedAt: string } | null
    }
export type RefusedCell = Extract<CellResult, { outcome: "refused" }>

export type RowSaveOutcome =
  | { rowId: string; status: "done"; cells: CellResult[]; assigneeCleared: string | null }
  // Refused whole: the student moved to a school the caller can't see, can't be found, or the role can't save.
  | { rowId: string; status: "refused"; reason: "no_access" | "not_found" | "forbidden" }
  // The budget ran out before this student, or the save failed for a moment: the changes stay to save again.
  | { rowId: string; status: "not_tried" }

export type SaveCellsOutcome = { ok: true; rows: RowSaveOutcome[] } | { ok: false; reason: "not_read" | "forbidden" | "signed_out" | "unavailable" }

export type CheckAsk = {
  rowId: string
  leadId: string
  // The drafted Class and Day or boarding, or null when not changed.
  className: LeadClass | null
  dayOrBoarding: string | null
  // Whether Class or Gender changed, so the student's stream seat is read.
  seat: boolean
  // The student's gender, drafted or saved: the seat is read with it when the role can't see payments.
  gender: StudentGender | null
}

export type CheckRead = {
  rowId: string
  // The School fee before and after, in whole TZS; null when it doesn't change or can't be shown.
  fee: { from: number; to: number } | null
  // The assignee a Class change would remove, by name.
  assigneeCleared: string | null
  // The stream seat the student holds now.
  seat: { className: LeadClass; label: string; takes: StreamTakes } | null
}
