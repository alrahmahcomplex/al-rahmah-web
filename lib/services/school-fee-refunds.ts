import type { SupabaseClient } from "@supabase/supabase-js"

import type { Result } from "./result"
import type { SeatPriority } from "./school-fee-payments"
import { noAccess, type NoAccess } from "./no-access"

// Refunds (#590): school-fee money given back to the family of a child on
// Lost seats. Recording one closes the application as Declined, No seat
// available. Every rule lives in the database (record_school_fee_refund,
// preview_school_fee_refund, lead_school_fee_refunds); this file turns its
// answers into a Result.

export type RefundInput = {
  // Whole TZS above zero, up to Total paid.
  amount: number
  // YYYY-MM-DD, today in Tanzania or earlier.
  refundedOn: string
  note: string | null
}

export type RefundError =
  | "amount_not_positive"
  | "amount_not_whole"
  | "amount_too_large"
  // More than the family has paid, net of earlier refunds.
  | "over_total_paid"
  | "date_missing"
  | "date_in_future"
  | "note_too_long"
  // The child is not on Lost seats (any more).
  | "no_lost_seat"
  | "lead_closed"
  // The same request id was sent with other details.
  | "request_reused"
  | "forbidden"
  | "not_found"
  | "unavailable"

const REFUSALS: ReadonlySet<string> = new Set<RefundError>([
  "amount_not_positive",
  "amount_not_whole",
  "amount_too_large",
  "over_total_paid",
  "date_missing",
  "date_in_future",
  "note_too_long",
  "no_lost_seat",
  "lead_closed",
  "request_reused",
])

type RpcError = { message: string; code?: string }

function refundError(error: RpcError, doing: string): RefundError {
  if (error.message === "not_permitted" || error.message === "forbidden" || error.code === "42501") return "forbidden"
  // 22P02: the lead id isn't a uuid, so no lead has it.
  if (error.message === "not_found" || error.code === "22P02") return "not_found"
  if (REFUSALS.has(error.message)) return error.message as RefundError
  // 22007/22008: a date the database can't read.
  if (error.code === "22007" || error.code === "22008") return "date_missing"
  console.error(`Could not ${doing}`, error)
  return "unavailable"
}

/** What recording the refund would do, for its review. */
export type RefundPreview = {
  amount: number
  refundedOn: string
  totalPaid: number
  totalPaidAfter: number
  priority: SeatPriority | null
  priorityAfter: SeatPriority | null
}

type PreviewRow = {
  amount: number
  refunded_on: string
  total_paid: number
  total_paid_after: number
  priority: SeatPriority | null
  priority_after: SeatPriority | null
}

/** The review step: the same checks as the recording, and nothing recorded. Needs payments.record. */
export async function previewRefund(
  supabase: SupabaseClient,
  leadId: string,
  input: Pick<RefundInput, "amount" | "refundedOn">,
): Promise<Result<RefundPreview, RefundError> | NoAccess> {
  const { data, error } = await supabase.rpc("preview_school_fee_refund", {
    lead_id: leadId,
    amount: input.amount,
    refunded_on: input.refundedOn,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: refundError(error, "preview a refund") }
  const row = data as PreviewRow
  return {
    ok: true,
    data: {
      amount: Number(row.amount),
      refundedOn: row.refunded_on,
      totalPaid: Number(row.total_paid),
      totalPaidAfter: Number(row.total_paid_after),
      priority: row.priority,
      priorityAfter: row.priority_after,
    },
  }
}

export type RecordedRefund = { refundId: string; totalPaid: number }

/**
 * Records the refund under the signed-in staff member and closes the
 * application. Needs payments.record. `requestId` names this one refund: a
 * retry with it hands back the refund already recorded.
 */
export async function recordRefund(
  supabase: SupabaseClient,
  leadId: string,
  input: RefundInput,
  requestId: string,
): Promise<Result<RecordedRefund, RefundError> | NoAccess> {
  const { data, error } = await supabase.rpc("record_school_fee_refund", {
    lead_id: leadId,
    amount: input.amount,
    refunded_on: input.refundedOn,
    note: input.note,
    request_id: requestId,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: refundError(error, "record a refund") }
  const row = data as { refund_id: string; total_paid: number }
  return { ok: true, data: { refundId: row.refund_id, totalPaid: Number(row.total_paid) } }
}

/** One refund as the School fee tab lists it. */
export type SchoolFeeRefund = {
  id: string
  amount: number
  refundedOn: string
  note: string | null
  recordedAt: string
  // Looked up when read, so a deactivated staff member still shows by name.
  recordedBy: string | null
}

type RefundRow = {
  id: string
  amount: number
  refunded_on: string
  note: string | null
  recorded_at: string
  recorded_by_name: string | null
}

/** A child's refunds, newest first. Needs payments.view. */
export async function listRefunds(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<SchoolFeeRefund[], "forbidden" | "not-found" | "unavailable"> | NoAccess> {
  const { data, error } = await supabase.rpc("lead_school_fee_refunds", { lead_id: leadId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
    console.error("Could not list a lead's school-fee refunds", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as RefundRow[]).map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      refundedOn: row.refunded_on,
      note: row.note,
      recordedAt: row.recorded_at,
      recordedBy: row.recorded_by_name,
    })),
  }
}
