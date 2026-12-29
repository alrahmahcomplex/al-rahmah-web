"use server"

import { previewEnrolmentEnd } from "@/lib/services/lead-cells"
import { DAY_OR_BOARDING, LEAD_CLASSES } from "@/lib/services/leads"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { CellSaveRow, SaveCellsOutcome } from "../student-cells/cells"
import { isId, MOST_ROWS, saveStudentCells } from "../student-cells/save"
import type { EnrolmentAsk } from "./enrolment-end"

// Students read at once.
const AT_ONCE = 4

/** Saves the Enrollments table's changed cells (#827). A change that would end a student's enrolment is refused by the database. */
export async function saveEnrollmentTable(rows: CellSaveRow[]): Promise<SaveCellsOutcome> {
  return saveStudentCells(rows, { fields: ["class_name", "day_or_boarding", "gender"], interviews: false, permissions: ["leads.edit"], keepsEnrolment: true, event: "enrollment_cells_saved" })
}

/**
 * Which of these unsaved Class and Day or boarding changes would end the
 * student's enrolment, in the order asked: the cells of each, or null for one
 * that couldn't be read. Never an amount, whoever asks. The database checks
 * leads.edit and the school again.
 */
export async function readEnrolmentEnds(asks: EnrolmentAsk[]): Promise<(("class" | "boarding")[] | null)[] | null> {
  if (!Array.isArray(asks) || asks.length > MOST_ROWS) return null
  for (const ask of asks) if (!ask || typeof ask !== "object" || !isId(ask.leadId) || !LEAD_CLASSES.includes(ask.className) || !DAY_OR_BOARDING.includes(ask.dayOrBoarding)) return null
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return null

  const readOne = async ({ leadId, className, dayOrBoarding }: EnrolmentAsk) => {
    try {
      const ends = await previewEnrolmentEnd(supabase, leadId, { className, dayOrBoarding })
      return ends.ok ? ends.data.map((cell) => (cell === "class_name" ? ("class" as const) : ("boarding" as const))) : null
    } catch (error) {
      // The save still refuses it.
      console.error("Could not check whether a change ends the enrolment", error)
      return null
    }
  }
  const ends: (("class" | "boarding")[] | null)[] = []
  for (let at = 0; at < asks.length; at += AT_ONCE) ends.push(...(await Promise.all(asks.slice(at, at + AT_ONCE).map(readOne))))
  return ends
}
