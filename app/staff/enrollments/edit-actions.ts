"use server"

import { MOST_ENROLMENT_ENDS, previewEnrolmentEnds } from "@/lib/services/lead-cells"
import { DAY_OR_BOARDING, LEAD_CLASSES } from "@/lib/services/leads"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { CellSaveRow, SaveCellsOutcome } from "../student-cells/cells"
import { isId, MOST_ROWS, saveStudentCells } from "../student-cells/save"
import type { EnrolmentAsk } from "./enrolment-end"

// Calls of up to MOST_ENROLMENT_ENDS students at once.
const AT_ONCE = 2

/** Saves the Enrollments table's changed cells (#827). A change that would end a student's enrolment is refused by the database. */
export async function saveEnrollmentTable(rows: CellSaveRow[]): Promise<SaveCellsOutcome> {
  return saveStudentCells(rows, { fields: ["class_name", "day_or_boarding", "gender"], interviews: false, permissions: ["leads.edit"], keepsEnrolment: true, event: "enrollment_cells_saved" })
}

/**
 * Which of these unsaved Class and Day or boarding changes would end the
 * student's enrolment, in the order asked: the cells of each, or null for one
 * that couldn't be read. Never an amount, whoever asks. The database checks
 * leads.edit and the school again. An import can ask about hundreds (#828), so
 * they go many to a call.
 */
export async function readEnrolmentEnds(asks: EnrolmentAsk[]): Promise<(("class" | "boarding")[] | null)[] | null> {
  if (!Array.isArray(asks) || asks.length > MOST_ROWS) return null
  for (const ask of asks) if (!ask || typeof ask !== "object" || !isId(ask.leadId) || !LEAD_CLASSES.includes(ask.className) || !DAY_OR_BOARDING.includes(ask.dayOrBoarding)) return null
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return null

  const readSome = async (some: EnrolmentAsk[]) => {
    try {
      const read = await previewEnrolmentEnds(supabase, some)
      if (read.ok) return read.data.map((cells) => cells && cells.map((cell) => (cell === "class_name" ? ("class" as const) : ("boarding" as const))))
    } catch (error) {
      console.error("Could not check whether changes end the enrolment", error)
    }
    // The save still refuses them.
    return some.map(() => null)
  }
  const parts = Array.from({ length: Math.ceil(asks.length / MOST_ENROLMENT_ENDS) }, (_, n) => asks.slice(n * MOST_ENROLMENT_ENDS, (n + 1) * MOST_ENROLMENT_ENDS))
  const ends: (("class" | "boarding")[] | null)[] = []
  for (let at = 0; at < parts.length; at += AT_ONCE) ends.push(...(await Promise.all(parts.slice(at, at + AT_ONCE).map(readSome))).flat())
  return ends
}
