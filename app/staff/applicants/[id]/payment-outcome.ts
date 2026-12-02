import type { LeadClass } from "@/lib/services/leads"
import type { PaymentError, PaymentPreview, RecordablePaymentType, RecordedPayment } from "@/lib/services/school-fee-payments"
import type { Stream, StreamTakes } from "@/lib/services/streams"

import { formatShillings } from "../../fees/format"

// What Record payment is told after Review and after Confirm. A refusal
// names the field it is about, so the form can mark it. The codes never
// reach the screen.

export type PaymentField = "type" | "amount" | "paid_on"

// A refusal at 50 (#590) offers the Manager's new stream: other staff send
// the request, the Admissions Manager opens one there and then.
export type StreamAsk =
  | { kind: "request"; leadId: string; className: LeadClass; need: "Boys" | "Girls" | null; alreadySent: boolean }
  | { kind: "open"; leadId: string; studentName: string; year: number; className: LeadClass; streams: Stream[]; need: StreamTakes }

export type PaymentRefusal = { status: "refused"; field: PaymentField | null; message: string; ask?: StreamAsk }

// What the review says about the child's seat when the payment moves one
// (#590): the orange note, the stream a child goes over the seats of, or
// the seat taken, and, going over, the request for a new stream instead.
export type SeatReview = {
  note: string
  over: { stream: string; overBy: number; line: string } | null
  seat: string | null
  ask: Extract<StreamAsk, { kind: "request" }> | null
}

export type PreviewOutcome = { status: "preview"; preview: PaymentPreview; seat: SeatReview | null } | PaymentRefusal

// Once streams are on, a payment that places the child, or one below what
// books the seat, says so in a note instead of the plain message (v42).
export type SeatNote = { tone: "good" | "info"; title: string; text: string; stream?: string }

export type RecordPaymentOutcome = { status: "recorded"; message: string; seat?: SeatNote } | PaymentRefusal

// A Pre-Form One fee leaves Total paid and the Seat priority alone, so its
// confirmation says so instead of repeating them.
export function recordedPaymentOutcome(
  { totalPaid, priority }: Omit<RecordedPayment, "seat">,
  type?: RecordablePaymentType,
): RecordPaymentOutcome {
  if (type === "pre_form_one_fee") {
    return { status: "recorded", message: "Pre-Form One fee recorded. It doesn't count toward the School fee or Seat priority." }
  }
  const seat = priority === null ? "No Seat priority yet." : `Seat priority: ${priority}.`
  return { status: "recorded", message: `Payment recorded. Total paid is TZS ${formatShillings(totalPaid)}. ${seat}` }
}

// `doing` finishes "The payment could not be …" when the database is out of
// reach.
export function paymentRefusal(error: PaymentError, doing: "checked" | "recorded"): PaymentRefusal {
  switch (error) {
    case "lead_closed":
      return {
        status: "refused",
        field: null,
        message: "This application is closed, so it can't take payments. A Reopening request must be approved first.",
      }
    case "not_passed":
      return {
        status: "refused",
        field: null,
        message:
          "Payments can be recorded only once the applicant's current interview result is Passed or Conditional, or a reopening approved it to enrol without a retaken interview.",
      }
    case "no_schedule":
      return {
        status: "refused",
        field: null,
        message: "This applicant's enrollment year has no Fee schedule yet, so no payment can be recorded against it.",
      }
    case "invalid_type":
      return { status: "refused", field: "type", message: "Choose the payment type." }
    case "not_waivable":
      return {
        status: "refused",
        field: "type",
        message: "Fee waived can be recorded only while the applicant has a granted Qualified orphan discount.",
      }
    case "amount_not_allowed":
      return { status: "refused", field: "amount", message: "Fee waived has no amount. Leave the amount empty." }
    case "already_waived":
      return { status: "refused", field: "type", message: "This applicant's fee is already waived." }
    case "not_pre_form_one":
      return {
        status: "refused",
        field: "type",
        message: "A Pre-Form One fee can be recorded only while the Pre-Form One programme is selected on a FORM 1 applicant.",
      }
    case "amount_not_positive":
      return { status: "refused", field: "amount", message: "Enter an amount above zero." }
    case "amount_not_whole":
      return { status: "refused", field: "amount", message: "Enter the amount in whole shillings, with no cents." }
    case "amount_too_large":
      return { status: "refused", field: "amount", message: "This amount is too large to be a payment. Check it and enter it again." }
    case "date_missing":
      return { status: "refused", field: "paid_on", message: "Enter the payment date." }
    case "date_in_future":
      return { status: "refused", field: "paid_on", message: "The payment date can't be later than today." }
    case "seat_busy":
      return {
        status: "refused",
        field: null,
        message: "Another payment for one of these children is being saved. Try again in a moment.",
      }
    case "seat_outcome_changed":
      return { status: "refused", field: null, message: "The seats in this class changed after the review. Review the payment again." }
    case "forbidden":
      return { status: "refused", field: null, message: "Your role can't record school-fee payments." }
    case "not_found":
      return { status: "refused", field: null, message: "This application could not be found. Reload the page." }
    // The action reads the seat afresh and names why (v42’s red note); this
    // is only for when that read fails too.
    case "needs_new_stream":
    case "unavailable":
      return {
        status: "refused",
        field: null,
        message:
          doing === "recorded"
            ? "The payment could not be recorded. Nothing was saved. Try again in a moment."
            : "The payment could not be checked. Nothing was saved. Try again in a moment.",
      }
  }
}
