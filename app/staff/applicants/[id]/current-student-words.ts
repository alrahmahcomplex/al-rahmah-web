import type { MovedUpFrom } from "@/lib/services/current-students"
import type { SeatOutlook } from "@/lib/services/streams"

import type { LeadTab } from "./tabs"

// The current student's page's words and tabs (#581, prototype Class Seat
// Map v24), kept apart from the page so tests read them.

export const CURRENT_STUDENT_TABS = ["overview", "school-fee", "discounts"] as const satisfies readonly LeadTab[]

/** The tab to show: one of the three, else Overview. */
export function currentStudentTab(tab: LeadTab): LeadTab {
  return (CURRENT_STUDENT_TABS as readonly LeadTab[]).includes(tab) ? tab : "overview"
}

/** "Moved up from FORM 1 A"; the class alone when the file gave no stream. */
export function movedUpLine(from: MovedUpFrom): string {
  return `Moved up from ${from.label ? `${from.className} ${from.label}` : from.className}`
}

/** The seat's chip, as the stream page's desk names it; none until the student has a desk. */
export function seatChip(outlook: Pick<SeatOutlook, "placed" | "priority">): { label: string; tone: "wait" | "ok" | "taken" } | null {
  if (!outlook.placed) return null
  if (outlook.priority === null) return { label: "Occupied", tone: "wait" }
  if (outlook.priority === "Deposit") return { label: "Booked", tone: "ok" }
  return { label: outlook.priority === "Full" ? "Taken and locked" : "Taken", tone: "taken" }
}
