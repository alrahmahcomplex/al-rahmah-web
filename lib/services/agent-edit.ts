import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { emailTakenFrom, type EmailTaken } from "@/lib/email-in-use"

import type { Result } from "./result"

// Edit agent (#668, spec #666 decisions 1–8): one database function,
// edit_marketing_agent, corrects an agent's full name, mobile, WhatsApp,
// email and code in place. It checks agents.approve itself, writes one audit
// entry per changed field, retires the old code's key, and moves the login's
// mobile in the same transaction when the agent signs in with it.

export type AgentEditDraft = { fullName: string; phone: string; whatsapp: string; email: string; code: string }

export type AgentEditField = "full_name" | "phone" | "whatsapp" | "email" | "code"

export type AgentEditError =
  | { kind: "forbidden" }
  | { kind: "not-found" }
  | { kind: "retired" }
  | { kind: "no-change" }
  | { kind: "invalid"; field: AgentEditField }
  // The agent holding the mobile; null when another login holds it.
  | { kind: "phone-taken"; phone: string; holder: { fullName: string; code: string } | null }
  // How many applicants carry the code, which therefore stays.
  | { kind: "code-carried"; students: number }
  // An earlier, retired record of this agent (a Recreate) holds the code,
  // which therefore stays: Delete agent finds the records by it.
  | { kind: "code-recreated" }
  // An agent or a Promo code holds the code now.
  | { kind: "code-taken"; code: string; holder: string }
  // A record held it once, or it was deleted: it is never given out again.
  | { kind: "retired-code" }
  // A joined agent's email is theirs to change.
  | { kind: "email-locked" }
  | EmailTaken
  | { kind: "uncertain" }

export type EditedAgent = {
  agent: { id: string; fullName: string; phone: string | null; whatsapp: string | null; email: string | null; code: string }
  changed: AgentEditField[]
  // The code before this edit, when the code changed.
  previousCode: string | null
  // Whether the agent's sign-in moved to the new mobile.
  loginMoved: boolean
}

type DbError = { message: string; code?: string; details?: string | null }

function detail(error: DbError): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(error.details ?? "")
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const FIELDS: readonly AgentEditField[] = ["full_name", "phone", "whatsapp", "email", "code"]

// Also reads the refusals save_agent_cells passes on (agent-cells.ts).
export function agentEditRefusal(error: DbError, draft: Pick<AgentEditDraft, "phone" | "email" | "code">): AgentEditError | null {
  const found = detail(error)
  const text = (value: unknown) => (typeof value === "string" ? value : "")
  switch (error.message) {
    case "not_permitted":
      return { kind: "forbidden" }
    case "not_found":
      return { kind: "not-found" }
    case "agent_retired":
      return { kind: "retired" }
    case "no_change":
      return { kind: "no-change" }
    case "invalid": {
      const field = found?.field
      return FIELDS.includes(field as AgentEditField) ? { kind: "invalid", field: field as AgentEditField } : null
    }
    case "phone_taken":
      return {
        kind: "phone-taken",
        phone: draft.phone,
        holder: found && typeof found.full_name === "string" ? { fullName: found.full_name, code: text(found.code) } : null,
      }
    case "code_carried":
      return { kind: "code-carried", students: typeof found?.students === "number" ? found.students : 0 }
    case "code_taken":
      return { kind: "code-taken", code: text(found?.code) || draft.code, holder: text(found?.name) }
    case "code_recreated":
      return { kind: "code-recreated" }
    case "retired_code":
      return { kind: "retired-code" }
    case "email_locked":
      return { kind: "email-locked" }
    case "email_taken":
      return emailTakenFrom(error.details, draft.email)
  }
  // A malformed id is no agent at all; a signed-out call has no grant.
  if (error.code === "22P02" && /uuid/i.test(error.message)) return { kind: "not-found" }
  if (error.code === "42501") return { kind: "forbidden" }
  return null
}

type EditRow = {
  agent: { id: string; full_name: string; phone: string | null; whatsapp: string | null; email: string | null; code: string }
  changed: AgentEditField[]
  previous_code: string | null
  login_moved: boolean
}

// Saves the sheet's five boxes. Each value is what the box holds now: an
// empty code box keeps the code, an empty email removes it (before the agent
// joins), and a joined agent's email is left as it is.
export async function editAgent(supabase: SupabaseClient, agentId: string, draft: AgentEditDraft): Promise<Result<EditedAgent, AgentEditError>> {
  const { data, error } = await supabase.rpc("edit_marketing_agent", {
    agent_id: agentId,
    full_name: draft.fullName,
    phone: draft.phone,
    whatsapp: draft.whatsapp,
    email: draft.email,
    code: draft.code,
  })
  if (error) {
    const refused = agentEditRefusal(error, draft)
    if (refused) return { ok: false, error: refused }
    console.error("Could not edit a Marketing Agent", error)
    return { ok: false, error: { kind: "uncertain" } }
  }
  const row = data as EditRow
  return {
    ok: true,
    data: {
      agent: {
        id: row.agent.id,
        fullName: row.agent.full_name,
        phone: row.agent.phone,
        whatsapp: row.agent.whatsapp,
        email: row.agent.email,
        code: row.agent.code,
      },
      changed: row.changed,
      previousCode: row.previous_code,
      loginMoved: row.login_moved,
    },
  }
}
