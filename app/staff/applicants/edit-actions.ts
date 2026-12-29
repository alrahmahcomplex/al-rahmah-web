"use server"

import type { CellSaveRow, SaveCellsOutcome } from "../student-cells/cells"
import { saveStudentCells } from "../student-cells/save"

/** Saves the Applicants table's changed cells (#820): no interview is named, so no interview cell can be sent. */
export async function saveApplicantCells(rows: CellSaveRow[]): Promise<SaveCellsOutcome> {
  return saveStudentCells(rows, { fields: ["class_name", "day_or_boarding", "gender"], interviews: false, permissions: ["leads.edit"], event: "applicant_cells_saved" })
}
