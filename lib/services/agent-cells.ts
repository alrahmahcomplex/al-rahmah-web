import type { SupabaseClient } from "@supabase/supabase-js"

import { agentEditRefusal, type AgentEditError } from "./agent-edit"
import { discountRefusal, type DiscountWriteError } from "./discount-codes"
import type { Result } from "./result"

// Saving the Marketing Agents table's changed cells (#822). The database
// decides everything (save_agent_cells), through the functions Edit agent and
// the discount sheet save with; this call only translates what it answers, so
// a refusal reads as it does there.

// The cells the table edits, and what each holds. The discount is the amount
// the agent's code gives, in whole TZS.
export type AgentCellValues = {
  full_name: string | null
  phone: string | null
  code: string | null
  discount: number | null
}

export type AgentCellField = keyof AgentCellValues

// One changed cell: what the screen showed (`from`) and the new value.
export type AgentCellChange = {
  [F in AgentCellField]: { field: F; from: AgentCellValues[F]; to: AgentCellValues[F] }
}[AgentCellField]

export type AgentCellRefusal =
  // Someone changed it since the screen showed `from`: the value now and who
  // changed it, for a caller with leads.view.
  | { code: "stale"; now?: unknown; changedBy: { staffName: string | null; changedAt: string } | null }
  | { code: "retired" }
  | { code: "not_permitted" }
  // What Edit agent, or the discount sheet, refuses it with.
  | { code: "edit"; error: AgentEditError }
  | { code: "discount"; error: DiscountWriteError }
  // Another cell saved with it was refused.
  | { code: "partner_refused" }
  | { code: "failed" }

export type AgentCellOutcome = { field: AgentCellField; outcome: "saved" } | ({ field: AgentCellField; outcome: "refused" } & AgentCellRefusal)

export type SaveAgentCellsError = "forbidden" | "not_found" | "invalid" | "unavailable"

type AnswerRow = {
  field: AgentCellField
  outcome: "saved" | "refused"
  code?: "stale" | "retired" | "not_permitted" | "refused" | "partner_refused" | "failed"
  // For refused: today's function's own refusal, and its detail.
  reason?: string
  detail?: unknown
  now?: unknown
  changed?: { changed_at: string; staff_name: string | null } | null
}

function refusalOf(cell: AnswerRow, changes: readonly AgentCellChange[]): AgentCellRefusal {
  switch (cell.code) {
    case "stale":
      return {
        code: "stale",
        ...("now" in cell && { now: cell.now }),
        changedBy: cell.changed ? { staffName: cell.changed.staff_name, changedAt: cell.changed.changed_at } : null,
      }
    case "retired":
    case "not_permitted":
    case "partner_refused":
      return { code: cell.code }
    case "refused": {
      const error = { message: cell.reason ?? "", details: cell.detail ? JSON.stringify(cell.detail) : null }
      if (cell.field === "discount") {
        const refused = discountRefusal(error)
        return refused ? { code: "discount", error: refused } : { code: "failed" }
      }
      const typed = (field: "phone" | "code") => String(changes.find((change) => change.field === field)?.to ?? "")
      const refused = agentEditRefusal(error, { phone: typed("phone"), code: typed("code"), email: "" })
      return refused ? { code: "edit", error: refused } : { code: "failed" }
    }
    default:
      return { code: "failed" }
  }
}

// Saves one agent's changed cells. Each group (Mobile; Agent with Code;
// Discount) saves whole or not at all, so the answer can mix saved and
// refused cells, in the order sent. Agent, Mobile and Code need
// agents.approve; Discount needs discount_codes.manage and `reason`. A new
// mobile moves the sign-in of an agent who signs in with theirs, in the same
// transaction.
export async function saveAgentCells(
  supabase: SupabaseClient,
  agentId: string,
  changes: AgentCellChange[],
  reason: string | null,
): Promise<Result<AgentCellOutcome[], SaveAgentCellsError>> {
  const { data, error } = await supabase.rpc("save_agent_cells", { agent_id: agentId, changes, reason })
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    if (error.message === "invalid") return { ok: false, error: "invalid" }
    console.error("Could not save a Marketing Agent's table cells", error)
    return { ok: false, error: "unavailable" }
  }
  const { cells } = data as { cells: AnswerRow[] }
  return {
    ok: true,
    data: cells.map((cell) => (cell.outcome === "saved" ? { field: cell.field, outcome: "saved" } : { field: cell.field, outcome: "refused", ...refusalOf(cell, changes) })),
  }
}

// The agents whose login carries a mobile, which a new Mobile would move.
// Needs agents.approve.
export async function agentsSigningInWithMobile(supabase: SupabaseClient, agentIds: string[]): Promise<Result<Set<string>, "unavailable">> {
  const { data, error } = await supabase.rpc("agents_signing_in_with_mobile", { agent_ids: agentIds })
  if (error) {
    console.error("Could not read which agents sign in with their mobile", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: new Set((data as string[] | null) ?? []) }
}
