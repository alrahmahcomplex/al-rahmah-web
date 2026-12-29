"use server"

import { revalidatePath } from "next/cache"

import type { AgentCellChange, AgentCellField } from "@/lib/services/agent-cells"
import { agentsSigningInWithMobile, saveAgentCells } from "@/lib/services/agent-cells"
import { getAgentDiscountImpact, validAmount } from "@/lib/services/discount-codes"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { AgentRowOutcome, AgentSaveRow, SaveAgentsOutcome } from "./cells"

// Saving the Marketing Agents table's changed cells (#822), and what its Save
// check says beside them. Server Actions take input from anyone who can post
// to them, so the shape is checked here; the database checks each cell's
// permission and every rule (save_agent_cells).

// A save stops starting agents after this, so the action ends well inside the
// page's 60-second maxDuration. The agents not reached come back as not
// tried, and their changes stay as drafts.
const SAVE_BUDGET_MS = 45_000
const MOST_ROWS = 2000
// Fee impacts read at once.
const AT_ONCE = 4
const FIELDS: readonly AgentCellField[] = ["full_name", "phone", "code", "discount"]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value)

function validValue(field: AgentCellField, value: unknown): boolean {
  if (value === null) return true
  return field === "discount" ? typeof value === "number" && Number.isFinite(value) : typeof value === "string" && value.length <= 200
}

function rowsOf(input: unknown): AgentSaveRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MOST_ROWS) return null
  const rows: AgentSaveRow[] = []
  const seen = new Set<string>()
  for (const row of input as unknown[]) {
    if (!row || typeof row !== "object") return null
    const { agentId, changes } = row as Record<string, unknown>
    if (!isId(agentId) || seen.has(agentId)) return null
    seen.add(agentId)
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > FIELDS.length) return null
    const fields = new Set<unknown>()
    for (const change of changes as unknown[]) {
      if (!change || typeof change !== "object") return null
      const { field, from, to } = change as Record<string, unknown>
      if (!FIELDS.includes(field as AgentCellField) || fields.has(field)) return null
      if (!validValue(field as AgentCellField, from) || !validValue(field as AgentCellField, to)) return null
      fields.add(field)
    }
    rows.push({ agentId, changes: (changes as AgentCellChange[]).map(({ field, from, to }) => ({ field, from, to }) as AgentCellChange) })
  }
  return rows
}

/**
 * Saves the table's changes, one call per agent, one after the other: a
 * mobile one agent gives up is free for the next, and two agents given the
 * same mobile or code never race for it. A code given up is never free again. `reason` is the one typed for every
 * discount in the save.
 */
export async function saveAgentTable(input: AgentSaveRow[], reason: string | null): Promise<SaveAgentsOutcome> {
  const rows = rowsOf(input)
  if (!rows || (reason !== null && (typeof reason !== "string" || reason.length > 2000))) return { ok: false, reason: "not_read" }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok) return { ok: false, reason: staff.error === "signed-out" ? "signed_out" : staff.error === "unavailable" ? "unavailable" : "forbidden" }
  const { permissions } = staff.data
  if (!permissions.includes("agents.approve") && !permissions.includes("discount_codes.manage")) return { ok: false, reason: "forbidden" }

  const started = Date.now()
  const saveOne = async ({ agentId, changes }: AgentSaveRow): Promise<AgentRowOutcome> => {
    try {
      const saved = await saveAgentCells(supabase, agentId, changes, reason)
      if (saved.ok) return { agentId, status: "done", cells: saved.data }
      if (saved.error === "not_found" || saved.error === "forbidden") return { agentId, status: "refused", reason: saved.error }
    } catch (error) {
      console.error("Could not save a Marketing Agent's table cells", error)
    }
    return { agentId, status: "not_tried" }
  }
  const answers: AgentRowOutcome[] = []
  for (const row of rows) answers.push(Date.now() - started < SAVE_BUDGET_MS ? await saveOne(row) : { agentId: row.agentId, status: "not_tried" })

  const cells = answers.flatMap((row) => (row.status === "done" ? row.cells : []))
  // One line per save: counts and ids only.
  console.info(
    JSON.stringify({
      event: "agent_cells_saved",
      staffId: staff.data.id,
      agents: rows.length,
      saved: cells.filter((cell) => cell.outcome === "saved").length,
      refused: cells.filter((cell) => cell.outcome === "refused").length,
      refusedWhole: answers.filter((row) => row.status === "refused").length,
      notTried: answers.filter((row) => row.status === "not_tried").length,
      ms: Date.now() - started,
      agentIds: rows.map((row) => row.agentId),
    }),
  )

  revalidatePath("/staff/agents", "layout")
  // The Promo code sheet compares with the highest agent amount.
  if (cells.some((cell) => cell.field === "discount" && cell.outcome === "saved")) revalidatePath("/staff/promo-codes")
  return { ok: true, rows: answers }
}

export type AgentCheckAnswer = {
  // The agents whose sign-in a new mobile moves; null when it could not be read.
  movesSignIn: string[] | null
  // How many interview fees not yet Paid each new discount changes, by agent; one that could not be read is left out.
  fees: [agentId: string, count: number][]
}

/** What the Save check says: whose sign-in a new Mobile moves, and the unpaid fees each new Discount changes. Null when nothing could be read. */
export async function readAgentSaveCheck(input: { mobiles: string[]; discounts: { agentId: string; amount: number }[] }): Promise<AgentCheckAnswer | null> {
  const { mobiles, discounts } = input ?? {}
  if (!Array.isArray(mobiles) || mobiles.length > MOST_ROWS || !mobiles.every(isId)) return null
  if (!Array.isArray(discounts) || discounts.length > MOST_ROWS || !discounts.every((ask) => ask && isId(ask.agentId) && validAmount(ask.amount))) return null
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok) return null

  const fees: AgentCheckAnswer["fees"] = []
  const readFees = async () => {
    for (let at = 0; at < discounts.length; at += AT_ONCE) {
      await Promise.all(
        discounts.slice(at, at + AT_ONCE).map(async ({ agentId, amount }) => {
          const impact = await getAgentDiscountImpact(supabase, agentId, amount)
          if (impact.ok) fees.push([agentId, impact.data.length])
        }),
      )
    }
  }
  const [moving] = await Promise.all([mobiles.length ? agentsSigningInWithMobile(supabase, mobiles) : null, readFees()])
  return { movesSignIn: moving === null ? [] : moving.ok ? [...moving.data] : null, fees }
}
