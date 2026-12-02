"use server"

import { revalidatePath } from "next/cache"

import { asNotFound } from "@/lib/services/no-access"
import {
  isRecordablePaymentType,
  previewPayment,
  recordPayment,
  SEAT_CASES,
  type ExpectedSeat,
  type PaymentInput,
} from "@/lib/services/school-fee-payments"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import {
  paymentRefusal,
  recordedPaymentOutcome,
  type PaymentRefusal,
  type PreviewOutcome,
  type RecordPaymentOutcome,
} from "./payment-outcome"
import { seatAfter, seatBefore, seatMovedNote, seatRefusal, seatReview } from "./seat-reads"

// Server Actions take input from anyone who can post to them, so the shape is
// checked here, and the database then checks the rules and the permission.

function shapeRefusal(leadId: unknown, input: Partial<PaymentInput> | undefined): PaymentRefusal | null {
  if (typeof leadId !== "string") return paymentRefusal("not_found", "checked")
  if (!isRecordablePaymentType(input?.type)) return paymentRefusal("invalid_type", "checked")
  // Fee waived has no amount; every other type has a number.
  if (input.type === "fee_waived") {
    if (input.amount !== null) return paymentRefusal("amount_not_allowed", "checked")
  } else if (typeof input.amount !== "number" || !Number.isFinite(input.amount)) {
    return paymentRefusal("amount_not_positive", "checked")
  }
  if (typeof input.paidOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.paidOn)) {
    return paymentRefusal("date_missing", "checked")
  }
  return null
}

const SEAT_CASE_SET: ReadonlySet<unknown> = new Set(SEAT_CASES)
const MOVES_A_SEAT: ReadonlySet<string> = new Set(["orange", "over", "whole_fee"])

// What recording the payment would do. Records nothing.
export async function previewSchoolFeePayment(leadId: string, input: PaymentInput): Promise<PreviewOutcome> {
  const refused = shapeRefusal(leadId, input)
  if (refused) return refused

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "payments.record")
  if (!allowed.ok) return paymentRefusal("forbidden", "checked")

  const preview = await previewPayment(supabase, leadId, { type: input.type, amount: input.amount ?? null, paidOn: input.paidOn })
  if (!preview.ok) {
    return preview.error === "needs_new_stream" ? seatRefusal(supabase, leadId, allowed.data, "checked") : paymentRefusal(asNotFound(preview.error, "not_found"), "checked")
  }
  // A payment that moves a seat is never shown without what it does to the
  // seats: if that can't be read, the review fails and nothing can be confirmed.
  const seat = await seatReview(supabase, leadId, allowed.data, preview.data.seat)
  if (MOVES_A_SEAT.has(preview.data.seat.case) && !seat) return paymentRefusal("unavailable", "checked")
  return { status: "preview", preview: preview.data, seat }
}

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// What the review showed the payment doing to the seats, as the form always
// sends it back; anything else, none included, is a form that was tampered with.
function expectedSeat(expected: unknown): ExpectedSeat | undefined {
  if (typeof expected !== "object" || expected === null) return undefined
  const { case: seatCase, loserLeadId } = expected as Record<string, unknown>
  if (!SEAT_CASE_SET.has(seatCase)) return undefined
  if (loserLeadId !== null && (typeof loserLeadId !== "string" || !REQUEST_ID.test(loserLeadId))) return undefined
  return { case: seatCase as ExpectedSeat["case"], loserLeadId: loserLeadId as string | null }
}

// Records the payment the Accountant confirmed. `requestId` is the form's id
// for this payment, the same on every retry. `expected` is what its review
// showed it doing to the seats (#590): the database refuses the payment when
// the seats changed since, so a family never loses a seat staff didn't see go.
export async function recordSchoolFeePayment(
  leadId: string,
  input: PaymentInput,
  requestId: string,
  expected: ExpectedSeat,
): Promise<RecordPaymentOutcome> {
  const refused = shapeRefusal(leadId, input)
  if (refused) return refused
  if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) return paymentRefusal("unavailable", "recorded")
  const seat = expectedSeat(expected)
  if (seat === undefined) return paymentRefusal("seat_outcome_changed", "recorded")

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "payments.record")
  if (!allowed.ok) return paymentRefusal("forbidden", "recorded")

  const before = await seatBefore(supabase, leadId, input.type)
  const recorded = await recordPayment(
    supabase,
    leadId,
    { type: input.type, amount: input.amount ?? null, paidOn: input.paidOn },
    requestId,
    seat,
  )
  if (!recorded.ok) {
    return recorded.error === "needs_new_stream" ? seatRefusal(supabase, leadId, allowed.data, "recorded") : paymentRefusal(asNotFound(recorded.error, "not_found"), "recorded")
  }
  revalidatePath(`/staff/applicants/${leadId}`)
  const outcome = recordedPaymentOutcome(recorded.data, input.type)
  const note =
    (await seatMovedNote(supabase, leadId, recorded.data.seat, recorded.data.priority, seat)) ??
    (await seatAfter(supabase, leadId, before, input.amount ?? null))
  return note && outcome.status === "recorded" ? { ...outcome, seat: note } : outcome
}
