import type { SupabaseClient } from "@supabase/supabase-js"

import { noAccess } from "./no-access"
import type { Result } from "./result"

// Delete records (#644, ADR 0012): the five database functions that delete a
// record for good, each `(id, reason, confirm, dry_run)`. A dry run answers
// what the delete would do and changes nothing; the real one answers the same
// preview with the audit line's id. The database checks the permission, the
// reach, the reason and the typed name itself, so this module only calls it
// and translates what it answers.

export const DELETE_KINDS = ["student", "marketing_agent", "promo_code", "fee_schedule", "group_link"] as const
export type DeleteKind = (typeof DELETE_KINDS)[number]

export function isDeleteKind(value: unknown): value is DeleteKind {
  return typeof value === "string" && (DELETE_KINDS as readonly string[]).includes(value)
}

const FUNCTIONS: Record<DeleteKind, { fn: string; id: string }> = {
  student: { fn: "delete_student", id: "lead_id" },
  marketing_agent: { fn: "delete_marketing_agent", id: "agent_id" },
  promo_code: { fn: "delete_promo_code", id: "promo_code_id" },
  fee_schedule: { fn: "delete_fee_schedule", id: "fee_schedule_id" },
  group_link: { fn: "delete_group_link", id: "group_link_id" },
}

// The longest reason the database keeps.
export const DELETE_REASON_MAX = 300

// One line of the preview's deleted, used_by or kept lists. Every line has
// `item`; the rest depends on the item (see the delete functions).
export type DeleteItem = { item: string; count?: number } & Record<string, unknown>

export type DeletePreview = {
  kind: DeleteKind
  name: string
  // What the person types to confirm: the name, the code or the year.
  confirmText: string
  identity: Record<string, unknown>
  // A Fee schedule whose year is in use can't be deleted.
  blocked: boolean
  deleted: DeleteItem[]
  usedBy: DeleteItem[]
  kept: DeleteItem[]
}

export type DeleteError =
  // No Delete records, or no reach to this kind.
  | "not_permitted"
  // A student in a school the caller can't see.
  | "no_access"
  | "not_found"
  | "already_deleted"
  | "reason_required"
  | "reason_too_long"
  | "confirm_mismatch"
  // Someone else holds a lock the delete needs.
  | "busy"
  | "unavailable"

// A Fee schedule in use answers in_use with what uses it.
export type DeleteRefusal = { ok: false; error: DeleteError } | { ok: false; error: "in_use"; usedBy: DeleteItem[] }

const KNOWN: readonly DeleteError[] = [
  "not_permitted",
  "not_found",
  "already_deleted",
  "reason_required",
  "reason_too_long",
  "confirm_mismatch",
  "busy",
]

type RpcError = { message?: string; code?: string; details?: string | null }

function items(value: unknown): DeleteItem[] {
  return Array.isArray(value)
    ? value.filter((v): v is DeleteItem => typeof v === "object" && v !== null && typeof (v as DeleteItem).item === "string")
    : []
}

function toPreview(kind: DeleteKind, data: unknown): DeletePreview | null {
  if (typeof data !== "object" || data === null) return null
  const raw = data as Record<string, unknown>
  if (typeof raw.name !== "string" || typeof raw.confirm_text !== "string") return null
  return {
    kind,
    name: raw.name,
    confirmText: raw.confirm_text,
    identity: typeof raw.identity === "object" && raw.identity !== null ? (raw.identity as Record<string, unknown>) : {},
    blocked: raw.blocked === true,
    deleted: items(raw.deleted),
    usedBy: items(raw.used_by),
    kept: items(raw.kept),
  }
}

function refusal(error: RpcError, what: string): DeleteRefusal {
  if (noAccess(error)) return { ok: false, error: "no_access" }
  // 42501: the function isn't granted to the caller at all, as for someone signed out.
  if (error.code === "42501") return { ok: false, error: "not_permitted" }
  // A malformed id is a missing record, not an outage.
  if (error.code === "22P02") return { ok: false, error: "not_found" }
  if (error.message === "in_use") {
    let usedBy: DeleteItem[] = []
    try {
      usedBy = items(JSON.parse(error.details ?? "[]"))
    } catch {
      // The detail is always the list; a missing one shows no lines.
    }
    return { ok: false, error: "in_use", usedBy }
  }
  const known = KNOWN.find((code) => code === error.message)
  if (known) return { ok: false, error: known }
  console.error(`Could not ${what}`, error)
  return { ok: false, error: "unavailable" }
}

async function call(
  supabase: SupabaseClient,
  kind: DeleteKind,
  id: string,
  args: { reason: string | null; confirm: string | null; dryRun: boolean },
): Promise<Result<DeletePreview, never> | DeleteRefusal> {
  const { fn, id: idName } = FUNCTIONS[kind]
  const { data, error } = await supabase.rpc(fn, {
    [idName]: id,
    reason: args.reason,
    confirm: args.confirm,
    dry_run: args.dryRun,
  })
  if (error) return refusal(error, args.dryRun ? `preview a ${kind} delete` : `delete a ${kind}`)
  const preview = toPreview(kind, data)
  if (!preview) {
    console.error(`The ${kind} delete answered an unexpected shape`)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: preview }
}

// What deleting the record would do. Changes nothing. Needs Delete records
// and the kind's reach, as the delete does.
export function previewRecordDelete(supabase: SupabaseClient, kind: DeleteKind, id: string) {
  return call(supabase, kind, id, { reason: null, confirm: null, dryRun: true })
}

// Deletes the record for good. A delete that meets someone else's save
// (busy) is tried once more before it answers busy.
export async function deleteRecord(
  supabase: SupabaseClient,
  kind: DeleteKind,
  id: string,
  { reason, confirm }: { reason: string; confirm: string },
): Promise<Result<DeletePreview, never> | DeleteRefusal> {
  const first = await call(supabase, kind, id, { reason, confirm, dryRun: false })
  if (first.ok || first.error !== "busy") return first
  return call(supabase, kind, id, { reason, confirm, dryRun: false })
}

// The id of a year's Fee schedule or WhatsApp group link, which the pages
// read by year. Null when the year has none, or it can't be read.
export async function findYearRecordId(
  supabase: SupabaseClient,
  kind: "fee_schedule" | "group_link",
  year: number,
): Promise<Result<string | null, "unavailable">> {
  const table = kind === "fee_schedule" ? "fee_schedules" : "whatsapp_group_links"
  const { data, error } = await supabase.from(table).select("id").eq("enrollment_year", year).maybeSingle<{ id: string }>()
  if (error) {
    console.error(`Could not read the ${kind} id`, error)
    return { ok: false, error: "unavailable" }
  }
  return { ok: true, data: data?.id ?? null }
}
