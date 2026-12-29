"use server"

import type { CellSaveRow, SaveCellsOutcome } from "../student-cells/cells"
import { saveStudentCells } from "../student-cells/save"

/**
 * Saves the Applicants table's changed cells (#820, #821): no interview is
 * named, so no interview cell can be sent. One of the permissions lets a
 * person in; save_lead_cells then judges each cell by its own.
 */
export async function saveApplicantCells(rows: CellSaveRow[]): Promise<SaveCellsOutcome> {
  return saveStudentCells(rows, {
    fields: ["class_name", "day_or_boarding", "gender", "assignee", "follow_up_on"],
    interviews: false,
    permissions: ["leads.edit", "leads.assign", "follow_ups.record"],
    event: "applicant_cells_saved",
  })
}
