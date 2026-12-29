import type { SupabaseClient } from "@supabase/supabase-js"

import { promoRefusal, type PromoWriteError } from "./promo-codes"
import type { Result } from "./result"

// Saving the Promo codes table's changed cells (#823). The database decides
// everything (save_promo_cells), through the function the sheet saves with;
// this call only translates what it answers, so a refusal reads as it does
// there.

// The cells the table edits, and what each holds: the amount off in whole
// TZS, the last day as "YYYY-MM-DD" or null for no end.
export type PromoCellValues = {
  name: string | null
  note: string | null
  amount: number | null
  ends_on: string | null
}

export type PromoCellField = keyof PromoCellValues

// One changed cell: what the screen showed (`from`) and the new value.
export type PromoCellChange = {
  [F in PromoCellField]: { field: F; from: PromoCellValues[F]; to: PromoCellValues[F] }
}[PromoCellField]

export type PromoCellRefusal =
  // Someone changed it since the screen showed `from`: the value now and who changed it, when that is on record.
  | { code: "stale"; now: unknown; changedBy: { staffName: string | null; changedAt: string } | null }
  | { code: "ended" }
  // What the sheet's save refuses it with.
  | { code: "promo"; error: PromoWriteError }
  | { code: "failed" }

export type PromoCellOutcome = { field: PromoCellField; outcome: "saved" } | ({ field: PromoCellField; outcome: "refused" } & PromoCellRefusal)

export type SavePromoCellsError = "forbidden" | "not_found" | "invalid" | "unavailable"

type AnswerRow = {
  field: PromoCellField
  outcome: "saved" | "refused"
  code?: "ended" | "stale" | "refused" | "failed"
  // For refused: update_promo_code's own refusal, and its detail.
  reason?: string
  detail?: unknown
  now?: unknown
  changed?: { changed_at: string; staff_name: string | null } | null
}

function refusalOf(cell: AnswerRow): PromoCellRefusal {
  switch (cell.code) {
    case "stale":
      return { code: "stale", now: cell.now, changedBy: cell.changed ? { staffName: cell.changed.staff_name, changedAt: cell.changed.changed_at } : null }
    case "ended":
      return { code: "ended" }
    case "refused": {
      const error = promoRefusal({ message: cell.reason ?? "", details: cell.detail ? JSON.stringify(cell.detail) : null })
      return error ? { code: "promo", error } : { code: "failed" }
    }
    default:
      return { code: "failed" }
  }
}

// Saves one Promo code's changed cells, each on its own, so the answer can
// mix saved and refused cells, in the order sent. Needs
// discount_codes.manage; a new amount or last day needs `reason`.
export async function savePromoCells(
  supabase: SupabaseClient,
  promoId: string,
  changes: PromoCellChange[],
  reason: string | null,
): Promise<Result<PromoCellOutcome[], SavePromoCellsError>> {
  const { data, error } = await supabase.rpc("save_promo_cells", { promo_id: promoId, changes, reason })
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "invalid") return { ok: false, error: "invalid" }
    console.error("Could not save a Promo code's table cells", error)
    return { ok: false, error: "unavailable" }
  }
  const { cells } = data as { cells: AnswerRow[] }
  return { ok: true, data: cells.map((cell) => (cell.outcome === "saved" ? { field: cell.field, outcome: "saved" } : { field: cell.field, outcome: "refused", ...refusalOf(cell) })) }
}
