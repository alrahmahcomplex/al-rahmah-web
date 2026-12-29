"use server"

import type { CellSaveRow, SaveCellsOutcome } from "../student-cells/cells"
import { saveStudentCells } from "../student-cells/save"
import { EDIT_PERMISSIONS } from "./rules"

/** Saves the Interviews table's changed cells (#799, spec #794). */
export async function saveInterviewCells(rows: CellSaveRow[]): Promise<SaveCellsOutcome> {
  return saveStudentCells(rows, {
    fields: ["class_name", "day_or_boarding", "gender", "interviewed_on", "result", "score", "interview_fee"],
    interviews: true,
    permissions: EDIT_PERMISSIONS,
    event: "interview_cells_saved",
  })
}
