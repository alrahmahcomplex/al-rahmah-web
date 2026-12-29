import type { CellGetter, RowDrafts } from "@/components/kit"
import type { DayOrBoarding, LeadClass } from "@/lib/services/leads"

import { ENDS_ENROLMENT } from "../student-cells/words"
import type { BoardRow } from "./board"

// A Class or Day or boarding change that would end a student's enrolment is
// blocked in the Enrollments table (#827). The database judges it, from the
// payments; here is what the page asks and how it says the answer. Pure.

/** A student's Class and Day or boarding as the table shows them, with a change not saved yet. */
export type EnrolmentAsk = { leadId: string; className: LeadClass; dayOrBoarding: DayOrBoarding }

/** Which of the two changes ends the enrolment, by `askKey`. One not in it hasn't been read. */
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

/** Why a changed cell is red: it ends the enrolment, by itself or with the row's other change. Null for every other cell. */
export function enrolmentBlock(row: BoardRow, key: string, get: CellGetter, ends: EnrolmentEnds): string | null {
  if ((key !== "class" && key !== "boarding") || row.status !== "Enrolled") return null
  const cells = ends.get(askKey({ leadId: row.leadId, className: get("class") as LeadClass, dayOrBoarding: get("boarding") as DayOrBoarding }))
  return cells?.includes(key) ? ENDS_ENROLMENT[key] : null
}
