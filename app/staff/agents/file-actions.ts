"use server"

import { printTable, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { AGENTS_SOURCE } from "./table-source"

// Print on the Marketing Agents table (#818): it reads the rows again and
// records it, as an export does, then answers the pages' words.
export async function printAgents(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(AGENTS_SOURCE, ask)
}
