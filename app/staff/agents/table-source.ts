import "server-only"

import { listAllAgents } from "@/lib/services/marketing-agents"

import type { TableSource } from "../_table/take-out"
import { readAgentRows } from "./agent-rows"
import { AGENTS_TABLE, type AgentRow } from "./board"
import { readImportName } from "./import-name"

// Where Export and Print of the Marketing Agents table read their rows
// (#818): the list the page shows, under the person's own row-level security.
export const AGENTS_SOURCE: TableSource<AgentRow> = {
  table: AGENTS_TABLE,
  kind: "agents",
  opens: (staff) => staff.permissions.includes("leads.view"),
  readRows: async (supabase) => {
    const list = await listAllAgents(supabase)
    if (!list.ok) return list
    // No column shows a waiting email claim itself, so they aren't read.
    const { rows, emailUnknown } = await readAgentRows(supabase, list.data, { ok: true, data: [] })
    // The accounts come with the emails: without them the file would say no one has an account.
    return emailUnknown ? { ok: false, error: "unavailable" } : { ok: true, data: rows }
  },
  readNames: readImportName,
}
