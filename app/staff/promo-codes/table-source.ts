import "server-only"

import { listPromoCodes } from "@/lib/services/promo-codes"

import type { TableSource } from "../_table/take-out"
import { PROMO_TABLE, promoRows, type PromoRow } from "./board"

// Where Export and Print of the Promo codes table read their rows (#817): the
// list the page shows, read as the person asking.
export const PROMO_SOURCE: TableSource<PromoRow> = {
  table: PROMO_TABLE,
  kind: "promo_codes",
  opens: (staff) => staff.permissions.includes("leads.view"),
  readRows: async (supabase) => {
    const list = await listPromoCodes(supabase)
    return list.ok ? { ok: true, data: promoRows(list.data) } : { ok: false, error: "unavailable" }
  },
}
