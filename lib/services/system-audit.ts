import type { SupabaseClient } from "@supabase/supabase-js"

import { tanzaniaToday } from "@/lib/school-calendar"

import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// The Audit page, and the facts other screens keep from the audit history:
// when a lead's status or details last changed. The Super Admin reads every
// entry (#237); someone whose role manages another role reads their own and
// those of the staff they manage or managed, which audit_entries decides.

export type AuditArea = "lead" | "payment" | "staff_admin"

export const AUDIT_AREAS: readonly { value: AuditArea; label: string }[] = [
  { value: "lead", label: "Applicants" },
  { value: "payment", label: "Payments" },
  { value: "staff_admin", label: "Staff administration" },
]

// Actors that are not a staff member.
export const SYSTEM_ACTORS: readonly { value: string; label: string }[] = [
  { value: "system", label: "System" },
  { value: "public_form", label: "Admission form" },
  { value: "workbook_import", label: "Workbook import" },
]

// Where the next entries start: after this one, going back in time.
export type AuditCursor = { at: string; id: number }

export type AuditAsk = {
  // YYYY-MM-DD, East Africa Time, inclusive.
  from?: string | null
  to?: string | null
  // An Admission Number, or a record id.
  record?: string
  // One entry.
  entry?: number
  before?: AuditCursor
  // At most AUDIT_MOST.
  limit?: number
}

// The most entries one read returns.
export const AUDIT_MOST = 1000

export type AuditEntry = {
  id: number
  at: string
  area: AuditArea
  table: string | null
  recordId: string | null
  leadId: string | null
  admissionNumber: string | null
  action: string
  oldValues: Record<string, unknown> | null
  newValues: Record<string, unknown> | null
  actor: string
}

// The entries asked for, newest first; how many match from `before` on; and
// where the next ones start, null when these are the last.
export type AuditRead = { entries: AuditEntry[]; total: number; next: AuditCursor | null }

export type AuditError = "forbidden" | "invalid" | "unavailable"

type AuditRow = {
  id: number
  created_at: string
  scope: AuditArea
  table_name: string | null
  row_id: string | null
  lead_id: string | null
  admission_number: string | null
  action: string
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  actor_kind: string
  actor_staff_id: string | null
  actor_name: string | null
  total: number
}

function actorLabel(row: Pick<AuditRow, "actor_kind" | "actor_name">): string {
  if (row.actor_kind === "staff") return row.actor_name ?? "A former staff member"
  return SYSTEM_ACTORS.find((actor) => actor.value === row.actor_kind)?.label ?? row.actor_kind
}

export async function readAuditEntries(supabase: SupabaseClient, ask: AuditAsk): Promise<Result<AuditRead, AuditError>> {
  const { data, error } = await supabase.rpc("audit_entries", {
    from_day: ask.from ?? null,
    to_day: ask.to ?? null,
    record: ask.record ?? null,
    page_limit: ask.limit ?? AUDIT_MOST,
    before_at: ask.before?.at ?? null,
    before_id: ask.before?.id ?? null,
    entry_id: ask.entry ?? null,
  })
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "invalid") return { ok: false, error: "invalid" }
    console.error("Could not read the audit history", error)
    return { ok: false, error: "unavailable" }
  }

  const rows = (data ?? []) as AuditRow[]
  const total = rows.length > 0 ? Number(rows[0].total) : 0
  const last = rows.at(-1)
  return {
    ok: true,
    data: {
      total,
      next: last && total > rows.length ? { at: last.created_at, id: last.id } : null,
      entries: rows.map((row) => ({
        id: row.id,
        at: row.created_at,
        area: row.scope,
        table: row.table_name,
        recordId: row.row_id,
        leadId: row.lead_id,
        admissionNumber: row.admission_number,
        action: row.action,
        oldValues: row.old_values,
        newValues: row.new_values,
        actor: actorLabel(row),
      })),
    },
  }
}

// When the lead's status last changed, as a day in East Africa Time
// (YYYY-MM-DD). Needs leads.view. The date decorates the lead screen, so a
// failure is logged and the screen shows the status alone.
export async function getLeadStatusSince(supabase: SupabaseClient, leadId: string): Promise<Result<string, "unavailable"> | NoAccess> {
  const { data, error } = await supabase.rpc("lead_status_since", { lead_id: leadId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error || typeof data !== "string") {
    // A missing lead is the lead screen's own 404.
    if (error?.message === "not_found" || error?.code === "22P02") return { ok: false, error: "unavailable" }
    console.error("Could not read when a lead's status last changed", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: tanzaniaToday(new Date(data)) }
}

// When the details a Re-application compares last changed on the lead or the
// contact it holds, as the database wrote it; when the lead was made if they
// never changed. Needs leads.view. The date decorates the Re-application
// screen, so a failure is logged and the screen leaves it out.
export async function getLeadDetailsLastChanged(supabase: SupabaseClient, leadId: string): Promise<Result<string, "unavailable">> {
  const { data, error } = await supabase.rpc("lead_details_last_changed", { lead_id: leadId })
  if (error || typeof data !== "string") {
    console.error("Could not read when a lead's details last changed", error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data }
}

export type AuditActor = { id: string; name: string; roleId?: string }

// The staff an entry can name: everyone for the Super Admin; for a manager,
// themselves and the staff they manage or managed. `roleId` is left out for
// someone they no longer manage.
export async function getAuditActors(supabase: SupabaseClient): Promise<Result<AuditActor[], "unavailable">> {
  const { data, error } = await supabase.rpc("audit_staff")
  if (error) {
    console.error("Could not read the staff the audit names", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as { id: string; full_name: string; role_id: string | null }[]).map((s) => ({
      id: s.id,
      name: s.full_name,
      roleId: s.role_id ?? undefined,
    })),
  }
}

// One field's change as text: values are JSON as stored, so a column a
// later migration adds still shows under its own name.
export function auditValue(value: unknown): string {
  if (value === null || value === undefined) return "empty"
  return typeof value === "string" ? value : JSON.stringify(value)
}

export type AuditChange = { field: string; from: string | null; to: string }

// The fields an entry changed: on an update, each changed field from its old
// to its new value; otherwise every value it holds.
export function auditChanges(entry: Pick<AuditEntry, "action" | "oldValues" | "newValues">): AuditChange[] {
  const newValues = entry.newValues ?? {}
  const oldValues = entry.oldValues ?? {}
  return Object.keys(newValues).map((field) => ({
    field,
    from: entry.action === "update" ? auditValue(oldValues[field]) : null,
    to: auditValue(newValues[field]),
  }))
}
