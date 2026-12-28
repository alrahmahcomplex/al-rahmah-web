"use server"

import { printTable, type PrintAnswer, type TakeOutAsk } from "../_table/take-out"
import { PROMO_SOURCE } from "./table-source"

// Print on the Promo codes table (#817): the rows are read again and recorded, as an export is.
export async function printPromoCodes(ask: TakeOutAsk): Promise<PrintAnswer> {
  return printTable(PROMO_SOURCE, ask)
}
