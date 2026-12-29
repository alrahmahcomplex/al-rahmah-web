"use server"

import type { ImportAnswer } from "../_table/import-plan"
import { readImport } from "../_table/read-import"
import { printTable, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { opensStudentPage } from "../no-access/needs"
import { NOUNS } from "./board"
import { IMPORT_COLUMNS } from "./import-plan"
import { ENROLLMENTS_SOURCE } from "./table-source"

// Print on the Enrollments table (#826): the rows are read again and recorded, as an export is.
export async function printEnrollments(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(ENROLLMENTS_SOURCE, ask)
}

// Import (#828) only reads the file into cells, for staff who can edit the
// table. What it changes is worked out on the page, and saved, if at all, by
// edit mode's own save.
export async function readEnrollmentsFile(form: FormData): Promise<ImportAnswer> {
  return readImport(form, {
    names: { nouns: NOUNS },
    columns: IMPORT_COLUMNS,
    may: (staff) => opensStudentPage(staff) && staff.permissions.includes("leads.edit"),
  })
}
