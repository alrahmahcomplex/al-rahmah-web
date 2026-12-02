import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import { toAdjustment, type AdjustmentRow, type PaymentAdjustment } from "./payment-adjustments"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// School-fee payments: what the Accountant records against a lead's School
// fee, and the Seat priority the database derives from them. Every rule lives
// in the database; this file turns its answers into a Result.

// The school-fee types a payment of money can be recorded with, and an
// adjustment can correct a school-fee payment to.
export const PAYMENT_TYPES = [
  "full_payment",
  "initial_deposit",
  "first_instalment",
  "second_instalment",
  "third_instalment",
] as const
export type PaymentType = (typeof PAYMENT_TYPES)[number]

// What a payment can be recorded as: the school-fee payments of money; Fee
// waived, which has no amount and needs a granted Qualified orphan discount;
// and the Pre-Form One fee, which needs the Pre-Form One tick on a FORM 1
// lead and counts toward neither Total paid, Seat priority nor Enrolled.
export const RECORDABLE_PAYMENT_TYPES = [...PAYMENT_TYPES, "fee_waived", "pre_form_one_fee"] as const
export type RecordablePaymentType = (typeof RECORDABLE_PAYMENT_TYPES)[number]

// Every type a recorded payment may carry.
export type RecordedPaymentType = RecordablePaymentType

export const PAYMENT_TYPE_NAMES: Record<RecordedPaymentType, string> = {
  full_payment: "Full payment",
  initial_deposit: "Initial deposit",
  first_instalment: "First instalment",
  second_instalment: "Second instalment",
  third_instalment: "Third instalment",
  fee_waived: "Fee waived",
  pre_form_one_fee: "Pre-Form One fee",
}

export function isPaymentType(value: unknown): value is PaymentType {
  return typeof value === "string" && (PAYMENT_TYPES as readonly string[]).includes(value)
}

export function isRecordablePaymentType(value: unknown): value is RecordablePaymentType {
  return typeof value === "string" && (RECORDABLE_PAYMENT_TYPES as readonly string[]).includes(value)
}

// Lowest first. A lead with less than the minimum Initial deposit has none.
export const SEAT_PRIORITIES = ["Deposit", "First instalment", "Full"] as const
export type SeatPriority = (typeof SEAT_PRIORITIES)[number]

export type PaymentInput = {
  type: RecordablePaymentType
  // Whole TZS above zero; empty exactly for Fee waived.
  amount: number | null
  // YYYY-MM-DD, today in Tanzania or earlier.
  paidOn: string
}

export type PaymentError =
  | "lead_closed"
  // The lead's current interview isn't Passed, and no reopening approved it
  // to enrol without a retaken interview.
  | "not_passed"
  // The lead's enrollment year has no Fee schedule.
  | "no_schedule"
  | "invalid_type"
  // Fee waived without a granted Qualified orphan discount.
  | "not_waivable"
  // Fee waived with an amount.
  | "amount_not_allowed"
  // Fee waived when the lead already has it.
  | "already_waived"
  // The Pre-Form One fee while the tick is unset, or set on a lead no longer
  // in FORM 1.
  | "not_pre_form_one"
  | "amount_not_positive"
  | "amount_not_whole"
  | "amount_too_large"
  | "date_missing"
  | "date_in_future"
  // No step of the seat order can seat the child, who held no seat before
  // (#590): the Manager must open a new stream.
  | "needs_new_stream"
  // Another transaction holds the row of a child this payment would move
  // (often that family paying now): try again in a moment.
  | "seat_busy"
  // The seats changed after the review: what the payment does to them now
  // differs from what staff saw. Review again.
  | "seat_outcome_changed"
  | "forbidden"
  | "not_found"
  | "unavailable"

const REFUSALS: ReadonlySet<string> = new Set<PaymentError>([
  "lead_closed",
  "not_passed",
  "no_schedule",
  "invalid_type",
  "not_waivable",
  "amount_not_allowed",
  "already_waived",
  "not_pre_form_one",
  "amount_not_positive",
  "amount_not_whole",
  "amount_too_large",
  "date_missing",
  "date_in_future",
  "needs_new_stream",
  "seat_busy",
  "seat_outcome_changed",
])

type RpcError = { message: string; code?: string }

function paymentError(error: RpcError, doing: string): PaymentError {
  if (error.message === "not_permitted" || error.code === "42501") return "forbidden"
  // 22P02: the lead id isn't a uuid, so no lead has it.
  if (error.message === "not_found" || error.code === "22P02") return "not_found"
  if (REFUSALS.has(error.message)) return error.message as PaymentError
  // 22007/22008: a date the database can't read.
  if (error.code === "22007" || error.code === "22008") return "date_missing"
  console.error(`Could not ${doing}`, error)
  return "unavailable"
}

function rpcArgs(leadId: string, { type, amount, paidOn }: PaymentInput) {
  return { lead_id: leadId, payment_type: type, amount, paid_on: paidOn }
}

// ---------------------------------------------------------------------------
// What a payment does to the child's seat (#590).
// ---------------------------------------------------------------------------

// The seat order: none (no seat changes), empty (an empty seat), orange (an
// orange seat that can go), over (over the seats, up to 50), whole_fee (at
// 50, the seat of the child who paid the smallest share), waits (the child
// held a seat and goes on waiting).
export const SEAT_CASES = ["none", "empty", "orange", "over", "whole_fee", "waits"] as const
export type SeatCase = (typeof SEAT_CASES)[number]

export type SeatClaim = {
  case: SeatCase
  stream: { id: string; className: LeadClass; label: string; takes: "Boys" | "Girls" | "Mixed"; seats: number } | null
  // Children over the stream's seats once the payment is recorded.
  overBy: number
  // Waiting children seated over the seats before this child.
  seatedFirst: number
  // The child held a seat before the payment, waiting for one.
  heldSeat: boolean
  // The child who loses a seat; the name only for staff with leads.view.
  loser: SeatLoser | null
}

// The child who loses a seat (#590). Their Total paid and School fee only
// for staff with payments.view. For an orange seat, why it can go: the
// parent gave no date (`callOn`: the day of that call) or missed the date
// they gave (`callOn`: that date).
export type SeatLoser = {
  leadId: string
  admissionNumber: string
  studentName: string | null
  totalPaid: number | null
  schoolFee: number | null
  call: "no_date" | "missed" | null
  callOn: string | null
}

type SeatClaimRow = {
  case: SeatCase
  stream: { id: string; class_name: LeadClass; label: string | null; takes: "Boys" | "Girls" | "Mixed"; seats: number } | null
  over_by: number
  seated_first: number
  held_seat: boolean
  loser: {
    lead_id: string
    admission_number: string
    student_name: string | null
    // Absent before #590 C2's seat_claim_json.
    total_paid?: number | string | null
    school_fee?: number | null
    call?: "no_date" | "missed" | null
    call_on?: string | null
  } | null
}

function toSeatClaim(row: SeatClaimRow): SeatClaim {
  return {
    case: row.case,
    stream: row.stream
      ? { id: row.stream.id, className: row.stream.class_name, label: row.stream.label ?? "", takes: row.stream.takes, seats: row.stream.seats }
      : null,
    overBy: row.over_by,
    seatedFirst: row.seated_first,
    heldSeat: row.held_seat,
    loser: row.loser
      ? {
          leadId: row.loser.lead_id,
          admissionNumber: row.loser.admission_number,
          studentName: row.loser.student_name,
          totalPaid: row.loser.total_paid == null ? null : Number(row.loser.total_paid),
          schoolFee: row.loser.school_fee ?? null,
          call: row.loser.call === "no_date" || row.loser.call === "missed" ? row.loser.call : null,
          callOn: row.loser.call_on ?? null,
        }
      : null,
  }
}

// ---------------------------------------------------------------------------
// The preview before recording.
// ---------------------------------------------------------------------------

export type PaymentPreview = {
  schoolFee: number
  totalPaid: number
  totalPaidAfter: number
  balanceAfter: number
  priority: SeatPriority | null
  priorityAfter: SeatPriority | null
  // The Pre-Form One fee (null with no Fee schedule), what is paid toward it
  // now and after this payment, and the balance after. A Pre-Form One fee
  // payment moves only these; any other payment leaves them as they are.
  preFormOne: { fee: number | null; paid: number; paidAfter: number; balanceAfter: number | null }
  // What the payment does to the child's seat.
  seat: SeatClaim
}

type PreviewRow = {
  school_fee: number
  total_paid: number
  total_paid_after: number
  balance_after: number
  priority: SeatPriority | null
  priority_after: SeatPriority | null
  pre_form_one_fee: number | null
  pre_form_one_paid: number
  pre_form_one_paid_after: number
  pre_form_one_balance_after: number | null
  seat: SeatClaimRow
}

// What recording the payment would do: the new Total paid, balance and Seat
// priority. Records nothing. Refuses exactly what recordPayment refuses.
// Needs payments.record.
export async function previewPayment(
  supabase: SupabaseClient,
  leadId: string,
  payment: PaymentInput,
): Promise<Result<PaymentPreview, PaymentError> | NoAccess> {
  const { data, error } = await supabase.rpc("preview_school_fee_payment", rpcArgs(leadId, payment))
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: paymentError(error, "preview a school-fee payment") }
  const row = data as PreviewRow
  return {
    ok: true,
    data: {
      schoolFee: row.school_fee,
      totalPaid: row.total_paid,
      totalPaidAfter: row.total_paid_after,
      balanceAfter: row.balance_after,
      priority: row.priority,
      priorityAfter: row.priority_after,
      preFormOne: {
        fee: row.pre_form_one_fee,
        paid: row.pre_form_one_paid,
        paidAfter: row.pre_form_one_paid_after,
        balanceAfter: row.pre_form_one_balance_after,
      },
      seat: toSeatClaim(row.seat),
    },
  }
}

// ---------------------------------------------------------------------------
// Recording.
// ---------------------------------------------------------------------------

// What the payment did to the child's seat; null for a retry already
// recorded, a Pre-Form One fee, or before streams.
export type RecordedPayment = { paymentId: string; totalPaid: number; priority: SeatPriority | null; seat: SeatClaim | null }

type RecordedRow = { payment_id: string; total_paid: number; priority: SeatPriority | null; seat?: SeatClaimRow | null }

// What the review showed the payment would do to the seats. Without it the
// database accepts no seat move: a child waiting goes on waiting, and a
// payment that would seat anyone over the seats or cost anyone a seat is
// refused seat_outcome_changed.
export type ExpectedSeat = { case: SeatCase; loserLeadId: string | null }

// Records the payment under the signed-in staff member, on a lead whose
// current interview is Passed (or whose latest approved reopening chose Enrol
// without a retaken interview) and whose year has a Fee schedule. The payment
// is locked once recorded. Fee waived, with no amount, is taken only while
// the lead holds a granted Qualified orphan discount, and makes it Full. The
// Pre-Form One fee is taken only while the Pre-Form One tick applies, and
// leaves Total paid and the Seat priority as they were. Needs
// payments.record.
//
// `requestId` names this one payment: the caller makes it once and sends it
// again on a retry, which then returns the payment already recorded instead
// of recording a second one. `expected` is what the review showed it doing to
// the seats (#590); the database refuses seat_outcome_changed when the seats
// changed since.
export async function recordPayment(
  supabase: SupabaseClient,
  leadId: string,
  payment: PaymentInput,
  requestId: string,
  expected: ExpectedSeat | null = null,
): Promise<Result<RecordedPayment, PaymentError> | NoAccess> {
  const { data, error } = await supabase.rpc("record_school_fee_payment", {
    ...rpcArgs(leadId, payment),
    request_id: requestId,
    expected_case: expected?.case ?? null,
    expected_loser_lead_id: expected?.loserLeadId ?? null,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: paymentError(error, "record a school-fee payment") }
  const row = data as RecordedRow
  return {
    ok: true,
    data: { paymentId: row.payment_id, totalPaid: row.total_paid, priority: row.priority, seat: row.seat ? toSeatClaim(row.seat) : null },
  }
}

// ---------------------------------------------------------------------------
// Reading.
// ---------------------------------------------------------------------------

// What a payment says: as recorded, or as its newest adjustment corrected it.
export type PaymentValues = {
  type: RecordedPaymentType
  // Empty only for Fee waived.
  amount: number | null
  paidOn: string
}

// A payment's original entry, how it counts now, and every adjustment made
// to it.
export type SchoolFeePayment = PaymentValues & {
  id: string
  recordedAt: string
  // Looked up when read, so a deactivated staff member still shows by name.
  recordedBy: string | null
  // The newest adjustment's values, or the original's; null once voided.
  effective: PaymentValues | null
  // Oldest first.
  adjustments: PaymentAdjustment[]
}

type PaymentRow = {
  id: string
  payment_type: RecordedPaymentType
  amount: number | null
  paid_on: string
  recorded_at: string
  recorded_by_name: string | null
  voided: boolean
  effective_type: RecordedPaymentType | null
  effective_amount: number | null
  effective_paid_on: string | null
  adjustments: AdjustmentRow[]
}

// A lead's payments, newest effective payment date first, each with its
// adjustments. Needs leads.view and payments.view.
export async function listPayments(
  supabase: SupabaseClient,
  leadId: string,
): Promise<Result<SchoolFeePayment[], "forbidden" | "not-found" | "unavailable"> | NoAccess> {
  const { data, error } = await supabase.rpc("lead_school_fee_payments", { lead_id: leadId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "not_found" || error.code === "22P02") return { ok: false, error: "not-found" }
    console.error("Could not list a lead's school-fee payments", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: ((data ?? []) as PaymentRow[]).map((row) => ({
      id: row.id,
      type: row.payment_type,
      amount: row.amount,
      paidOn: row.paid_on,
      recordedAt: row.recorded_at,
      recordedBy: row.recorded_by_name,
      effective:
        row.voided || row.effective_type === null || row.effective_paid_on === null
          ? null
          : { type: row.effective_type, amount: row.effective_amount, paidOn: row.effective_paid_on },
      adjustments: (row.adjustments ?? []).map(toAdjustment),
    })),
  }
}

export type LeadSeatPriority = { priority: SeatPriority; reachedOn: string }

// The most leads one call may ask about: a page of the lead list is 50.
export const SEAT_PRIORITIES_PER_REQUEST = 200

// The Seat priority of each given lead that has one, by lead id, for the
// lead list's badges. Needs leads.view and payments.view.
export async function listSeatPriorities(
  supabase: SupabaseClient,
  leadIds: readonly string[],
): Promise<Result<Record<string, LeadSeatPriority>, "forbidden" | "unavailable">> {
  if (leadIds.length === 0) return { ok: true, data: {} }
  if (leadIds.length > SEAT_PRIORITIES_PER_REQUEST) throw new Error("Too many leads for one Seat priority request")
  const { data, error } = await supabase.rpc("lead_seat_priorities", { lead_ids: leadIds })
  if (error) {
    if (error.message === "forbidden" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not read leads' Seat priorities", error)
    return { ok: false, error: "unavailable" }
  }
  const priorities: Record<string, LeadSeatPriority> = {}
  for (const row of (data ?? []) as { lead_id: string; priority: SeatPriority; reached_on: string }[]) {
    priorities[row.lead_id] = { priority: row.priority, reachedOn: row.reached_on }
  }
  return { ok: true, data: priorities }
}
