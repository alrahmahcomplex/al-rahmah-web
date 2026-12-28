"use server"

import { printTable, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { ENROLLMENTS_SOURCE } from "./table-source"

// Print on the Enrollments table (#826): the rows are read again and recorded, as an export is.
export async function printEnrollments(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(ENROLLMENTS_SOURCE, ask)
}
