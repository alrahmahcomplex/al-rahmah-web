"use server"

import type { ImportAnswer } from "../_table/import-plan"
import { readImport } from "../_table/read-import"
import { printTable, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { opensStudentPage } from "../no-access/needs"
import { INTERVIEWS_TABLE, type ColumnKey } from "./board"
import { IMPORT_COLUMNS } from "./import-plan"
import { EDIT_PERMISSIONS } from "./rules"
import { INTERVIEWS_SOURCE } from "./table-source"

// Print and Import on the Interviews table (#811). Print reads the rows again
// and records it, as an export does, then answers the pages' words. Import
// only reads the file into cells: what it changes is worked out on the page,
// and saved, if at all, by edit mode's own save.

export async function printInterviews(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(INTERVIEWS_SOURCE, ask)
}

export async function readInterviewsFile(form: FormData): Promise<ImportAnswer<ColumnKey>> {
  return readImport(form, {
    names: INTERVIEWS_TABLE,
    columns: IMPORT_COLUMNS,
    // Import is for staff who can change something in the table.
    may: (staff) => opensStudentPage(staff) && EDIT_PERMISSIONS.some((permission) => staff.permissions.includes(permission)),
  })
}
