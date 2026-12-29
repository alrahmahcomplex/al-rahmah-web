"use server"

import { revalidatePath } from "next/cache"

import { validAmount } from "@/lib/services/discount-codes"
import { savePromoCells, type PromoCellChange, type PromoCellField } from "@/lib/services/promo-cells"
import { getPromoCodeImpact } from "@/lib/services/promo-codes"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { PromoRowOutcome, PromoSaveRow, SavePromosOutcome } from "./cells"

// Saving the Promo codes table's changed cells (#823), and the fees its Save
// check counts. Server Actions take input from anyone who can post to them,
// so the shape is checked here; the database checks the permission and every
// rule (save_promo_cells).

// A save stops starting codes after this, so the action ends well inside the
// page's 60-second maxDuration. The codes not reached come back as not
// tried, and their changes stay as drafts.
const SAVE_BUDGET_MS = 45_000
const MOST_ROWS = 2000
// Fee impacts read at once.
const AT_ONCE = 4
const FIELDS: readonly PromoCellField[] = ["name", "note", "amount", "ends_on"]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value)

function validValue(field: PromoCellField, value: unknown): boolean {
  if (value === null) return true
  if (field === "amount") return typeof value === "number" && Number.isFinite(value)
  return typeof value === "string" && (field === "ends_on" ? DAY.test(value) : value.length <= 2000)
}

function rowsOf(input: unknown): PromoSaveRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MOST_ROWS) return null
  const rows: PromoSaveRow[] = []
  const seen = new Set<string>()
  for (const row of input as unknown[]) {
    if (!row || typeof row !== "object") return null
    const { promoId, changes } = row as Record<string, unknown>
    if (!isId(promoId) || seen.has(promoId)) return null
    seen.add(promoId)
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > FIELDS.length) return null
    const fields = new Set<unknown>()
    for (const change of changes as unknown[]) {
      if (!change || typeof change !== "object") return null
      const { field, from, to } = change as Record<string, unknown>
      if (!FIELDS.includes(field as PromoCellField) || fields.has(field)) return null
      if (!validValue(field as PromoCellField, from) || !validValue(field as PromoCellField, to)) return null
      fields.add(field)
    }
    rows.push({ promoId, changes: (changes as PromoCellChange[]).map(({ field, from, to }) => ({ field, from, to }) as PromoCellChange) })
  }
  return rows
}

/** Saves the table's changes, one call per code, one after the other. `reason` is the one typed for every amount and last day in the save. */
export async function savePromoTable(input: PromoSaveRow[], reason: string | null): Promise<SavePromosOutcome> {
  const rows = rowsOf(input)
  if (!rows || (reason !== null && (typeof reason !== "string" || reason.length > 2000))) return { ok: false, reason: "not_read" }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok) return { ok: false, reason: staff.error === "signed-out" ? "signed_out" : staff.error === "unavailable" ? "unavailable" : "forbidden" }
  if (!staff.data.permissions.includes("discount_codes.manage")) return { ok: false, reason: "forbidden" }

  const started = Date.now()
  const saveOne = async ({ promoId, changes }: PromoSaveRow): Promise<PromoRowOutcome> => {
    try {
      const saved = await savePromoCells(supabase, promoId, changes, reason)
      if (saved.ok) return { promoId, status: "done", cells: saved.data }
      if (saved.error === "not_found" || saved.error === "forbidden") return { promoId, status: "refused", reason: saved.error }
    } catch (error) {
      console.error("Could not save a Promo code's table cells", error)
    }
    return { promoId, status: "not_tried" }
  }
  const answers: PromoRowOutcome[] = []
  for (const row of rows) answers.push(Date.now() - started < SAVE_BUDGET_MS ? await saveOne(row) : { promoId: row.promoId, status: "not_tried" })

  const cells = answers.flatMap((row) => (row.status === "done" ? row.cells : []))
  // One line per save: counts and ids only.
  console.info(
    JSON.stringify({
      event: "promo_cells_saved",
      staffId: staff.data.id,
      codes: rows.length,
      saved: cells.filter((cell) => cell.outcome === "saved").length,
      refused: cells.filter((cell) => cell.outcome === "refused").length,
      refusedWhole: answers.filter((row) => row.status === "refused").length,
      notTried: answers.filter((row) => row.status === "not_tried").length,
      ms: Date.now() - started,
      promoIds: rows.map((row) => row.promoId),
    }),
  )

  revalidatePath("/staff/promo-codes")
  return { ok: true, rows: answers }
}

/** One code's new amount, new last day, or both; what is left out stays as the code has it. */
export type PromoCheckAsk = { promoId: string; amount?: number; endsOn?: string | null }

/** How many interview fees not yet Paid each code's change moves, by code, for the Save check. One that could not be read is left out. */
export async function readPromoSaveCheck(asks: PromoCheckAsk[]): Promise<[promoId: string, count: number][]> {
  const valid = (ask: PromoCheckAsk) =>
    ask && isId(ask.promoId) && (ask.amount === undefined || validAmount(ask.amount)) && (ask.endsOn === undefined || validValue("ends_on", ask.endsOn))
  if (!Array.isArray(asks) || asks.length > MOST_ROWS || !asks.every(valid)) return []
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("discount_codes.manage")) return []

  const fees: [string, number][] = []
  for (let at = 0; at < asks.length; at += AT_ONCE) {
    await Promise.all(
      asks.slice(at, at + AT_ONCE).map(async ({ promoId, amount, endsOn }) => {
        const impact = await getPromoCodeImpact(supabase, promoId, { amount, endsOn })
        if (impact.ok) fees.push([promoId, impact.data.length])
      }),
    )
  }
  return fees
}
