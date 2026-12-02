"use server"

import { revalidatePath } from "next/cache"

import { asNotFound } from "@/lib/services/no-access"
import { previewRefund, recordRefund, type RefundInput } from "@/lib/services/school-fee-refunds"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { refundRefusal, type RecordRefundOutcome, type RefundPreviewOutcome, type RefundRefusal } from "./refund-outcome"

// Record a refund (#590). Server Actions take input from anyone who can post
// to them, so the shape is checked here, and the database then checks the
// rules and the permission.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

function shapeRefusal(leadId: unknown, input: Partial<RefundInput> | undefined, doing: "checked" | "recorded"): RefundRefusal | null {
  if (typeof leadId !== "string" || !UUID.test(leadId)) return refundRefusal("not_found", doing)
  if (typeof input?.amount !== "number" || !Number.isFinite(input.amount)) return refundRefusal("amount_not_positive", doing)
  if (typeof input.refundedOn !== "string" || !DAY.test(input.refundedOn)) return refundRefusal("date_missing", doing)
  if (input.note !== null && input.note !== undefined && typeof input.note !== "string") return refundRefusal("note_too_long", doing)
  return null
}

/** What recording the refund would do. Records nothing. */
export async function previewRefundAction(leadId: string, input: Pick<RefundInput, "amount" | "refundedOn">): Promise<RefundPreviewOutcome> {
  const refused = shapeRefusal(leadId, { ...input, note: null }, "checked")
  if (refused) return refused

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "payments.record")
  if (!allowed.ok) return refundRefusal("forbidden", "checked")

  const preview = await previewRefund(supabase, leadId, { amount: input.amount, refundedOn: input.refundedOn })
  if (!preview.ok) return refundRefusal(asNotFound(preview.error, "not_found"), "checked")
  return { status: "preview", preview: preview.data }
}

/** Records the refund staff confirmed, which closes the application. `requestId` is the same on every retry. */
export async function recordRefundAction(leadId: string, input: RefundInput, requestId: string): Promise<RecordRefundOutcome> {
  const refused = shapeRefusal(leadId, input, "recorded")
  if (refused) return refused
  if (typeof requestId !== "string" || !UUID.test(requestId)) return refundRefusal("unavailable", "recorded")

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "payments.record")
  if (!allowed.ok) return refundRefusal("forbidden", "recorded")

  const note = input.note?.trim() || null
  const recorded = await recordRefund(supabase, leadId, { amount: input.amount, refundedOn: input.refundedOn, note }, requestId)
  if (!recorded.ok) return refundRefusal(asNotFound(recorded.error, "not_found"), "recorded")
  revalidatePath(`/staff/applicants/${leadId}`)
  revalidatePath("/staff/follow-ups")
  revalidatePath("/staff/seats", "layout")
  return { status: "recorded" }
}
