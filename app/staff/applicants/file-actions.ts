"use server"

import { printTable, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { APPLICANTS_SOURCE } from "./table-source"

// Print on the Applicants table (#819): it reads the rows again and records
// it, as an export does, then answers the pages' words.
export async function printApplicants(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(APPLICANTS_SOURCE, ask)
}
