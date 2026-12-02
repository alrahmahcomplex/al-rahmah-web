"use server"

import { revalidatePath } from "next/cache"

import { recordSeatCall, type SeatCallKind, type SeatCallOutcome } from "@/lib/services/seat-calls"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { callRefusal } from "./seat-call-words"

// Record the call (#590). Server Actions take input from anyone who can post
// to them, so the shape is checked here; the database checks the permission,
// the seat and the rules.

export type SeatCallForm = {
  leadId: string
  kind: SeatCallKind
  outcome: SeatCallOutcome
  /** YYYY-MM-DD for a date outcome, "" otherwise. */
  promisedOn: string
  note: string
  requestId: string
}

export type SeatCallOutcomeResult = { status: "saved" } | { status: "refused"; field: string | null; message: string }

const KINDS = new Set(["orange", "lost"])
const OUTCOMES = new Set(["pays_by_date", "no_date", "whole_fee_by_date", "refund", "leaves"])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

function refused(kind: string, field: string | null = null): SeatCallOutcomeResult {
  return { status: "refused", field, message: callRefusal(kind, field) }
}

export async function saveSeatCall(form: SeatCallForm): Promise<SeatCallOutcomeResult> {
  if (typeof form !== "object" || form === null) return refused("invalid")
  const { leadId, kind, outcome, promisedOn, note, requestId } = form
  if (typeof leadId !== "string" || !UUID.test(leadId)) return refused("not-found")
  if (typeof requestId !== "string" || !UUID.test(requestId)) return refused("unavailable")
  if (typeof kind !== "string" || !KINDS.has(kind) || typeof outcome !== "string" || !OUTCOMES.has(outcome)) return refused("invalid", "outcome")
  if (typeof promisedOn !== "string" || (promisedOn !== "" && !DAY.test(promisedOn))) return refused("invalid", "promised_on")
  if (typeof note !== "string") return refused("invalid", "note")

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "follow_ups.record")
  if (!allowed.ok) return refused("forbidden")

  const result = await recordSeatCall(supabase, {
    leadId,
    kind,
    outcome,
    promisedOn: promisedOn || null,
    note: note.trim() || null,
    requestId,
  })
  if (!result.ok && result.error === "no_access") return refused("not-found")
  if (!result.ok) return refused(result.error.kind, result.error.kind === "invalid" ? result.error.field : null)
  revalidatePath("/staff/follow-ups")
  revalidatePath("/staff/seats", "layout")
  return { status: "saved" }
}
