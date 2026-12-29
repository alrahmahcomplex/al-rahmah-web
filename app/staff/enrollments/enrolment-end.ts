import type { RowDrafts } from "@/components/kit"
import type { DayOrBoarding, LeadClass } from "@/lib/services/leads"

import { ENDS_ENROLMENT } from "../student-cells/words"
import type { BoardRow } from "./board"

// A Class or Day or boarding change that would end a student's enrolment is
// blocked in the Enrollments table (#827). The database judges it, from the
// payments; here is what the page asks and how it says the answer. Pure.

/** A student's Class and Day or boarding as a save would leave them. */
export type EnrolmentAsk = { leadId: string; className: LeadClass; dayOrBoarding: DayOrBoarding }

/** Which of a student's two changes, as they are now, ends the enrolment, by the student's id. One not in it hasn't been read. */
export type EnrolmentEnds = ReadonlyMap<string, readonly ("class" | "boarding")[]>

export const askKey = ({ leadId, className, dayOrBoarding }: EnrolmentAsk) => `${leadId}|${className}|${dayOrBoarding}`

/** What to ask of a changed row, or null when nothing can end: the student only holds a seat, or neither cell changed. */
export function enrolmentAsk(row: BoardRow, changes: RowDrafts | undefined): EnrolmentAsk | null {
  if (row.status !== "Enrolled" || !(changes?.class || changes?.boarding)) return null
  return {
    leadId: row.leadId,
    className: (changes.class?.to ?? row.className) as LeadClass,
    dayOrBoarding: (changes.boarding?.to ?? row.dayOrBoarding) as DayOrBoarding,
  }
}

/** A row's changes as a save would send them: without the cells the last save refused. */
export function changesToSend(changes: RowDrafts | undefined, refused: Readonly<Record<string, string>> | undefined): RowDrafts | undefined {
  return changes && refused ? Object.fromEntries(Object.entries(changes).filter(([key]) => !refused[key])) : changes
}

/** Why a changed cell is red: it ends the enrolment, by itself or with the row's other change. Null for every other cell. */
export function enrolmentBlock(row: BoardRow, key: string, ends: EnrolmentEnds): string | null {
  return (key === "class" || key === "boarding") && ends.get(row.leadId)?.includes(key) ? ENDS_ENROLMENT[key] : null
}
