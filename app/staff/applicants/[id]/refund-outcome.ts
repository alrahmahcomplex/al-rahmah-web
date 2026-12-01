import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import type { RefundError, RefundPreview } from "@/lib/services/school-fee-refunds"
import type { OpenLostSeat } from "@/lib/services/seat-calls"
import { streamName } from "@/lib/services/streams"

import { formatShillings } from "../../fees/format"
import { dayMonth } from "../../follow-ups/seat-call-words"

// The words of Record a refund (#590, prototype Seat Map Build 2 v3, "Lost
// seat and refund"). A refusal names the field it is about, so the sheet can
// mark it. The codes never reach the screen.

export type RefundField = "amount" | "refunded_on" | "note"

// `retry`: the answer never came, or came as "unavailable", so the refund may
// have been recorded. The sheet stays on the review and Confirm sends the
// same request id, which hands back a refund already recorded.
export type RefundRefusal = { status: "refused"; field: RefundField | null; message: string; retry?: true }

export type RefundPreviewOutcome = { status: "preview"; preview: RefundPreview } | RefundRefusal

export type RecordRefundOutcome = { status: "recorded" } | RefundRefusal

/** The step card's line: "Lost the seat in FORM 1 C (Boys) on 2 Dec. The parent wants the money back." */
export function refundStepText(lost: Pick<OpenLostSeat, "className" | "stream" | "lostAt" | "wantsRefund">): string {
  const where = streamName(lost.className, lost.stream.label, lost.stream.takes)
  const lostOn = dayMonth(tanzaniaToday(new Date(lost.lostAt)))
  const said = lost.wantsRefund ? " The parent wants the money back." : ""
  return `Lost the seat in ${where} on ${lostOn}.${said}`
}

/** The closed card's line: "Declined, No seat available. Refund of TZS 200,000 recorded on 2 Dec 2026." */
export function refundClosedText(refund: { amount: number; recordedAt: string }): string {
  const on = formatDate(tanzaniaToday(new Date(refund.recordedAt)))
  return `Declined, No seat available. Refund of TZS ${formatShillings(refund.amount)} recorded on ${on}.`
}

/**
 * The request id Confirm sends: the same one while the refund's details are
 * the same, so a retry after a lost or "unavailable" answer hands back the
 * refund already recorded instead of recording another; new details get a
 * new id.
 */
export function refundRequest(
  previous: { key: string; id: string } | null,
  input: { amount: number; refundedOn: string; note: string | null },
  newId: () => string,
): { key: string; id: string } {
  const key = JSON.stringify([input.amount, input.refundedOn, input.note])
  return previous?.key === key ? previous : { key, id: newId() }
}

/** The amount's hint: "Up to TZS 200,000, what the family paid." */
export function refundAmountHint(totalPaid: number): string {
  return `Up to TZS ${formatShillings(totalPaid)}, what the family paid.`
}

// `doing` finishes "The refund could not be …" when the database is out of reach.
export function refundRefusal(error: RefundError, doing: "checked" | "recorded"): RefundRefusal {
  switch (error) {
    case "amount_not_positive":
      return { status: "refused", field: "amount", message: "Enter an amount above zero." }
    case "amount_not_whole":
      return { status: "refused", field: "amount", message: "Enter the amount in whole shillings, with no cents." }
    case "amount_too_large":
    case "over_total_paid":
      return { status: "refused", field: "amount", message: "A refund can't be more than what the family paid." }
    case "date_missing":
      return { status: "refused", field: "refunded_on", message: "Enter the refund date." }
    case "date_in_future":
      return { status: "refused", field: "refunded_on", message: "The refund date can't be later than today." }
    case "note_too_long":
      return { status: "refused", field: "note", message: "Keep the note to 1,000 characters or fewer." }
    case "no_lost_seat":
      return {
        status: "refused",
        field: null,
        message: "This child is no longer on Lost seats, so no refund can be recorded. Reload the page.",
      }
    case "lead_closed":
      return { status: "refused", field: null, message: "This application is closed, so no refund can be recorded." }
    case "request_reused":
      return {
        status: "refused",
        field: null,
        message: "This refund was already recorded with other details. Reload the page to see it.",
      }
    case "forbidden":
      return { status: "refused", field: null, message: "Your role can't record refunds." }
    case "not_found":
      return { status: "refused", field: null, message: "This application could not be found. Reload the page." }
    case "unavailable":
      return doing === "recorded"
        ? {
            status: "refused",
            field: null,
            message: "The refund could not be confirmed. Check your connection and press Confirm the refund again; it won't be recorded twice.",
            retry: true,
          }
        : { status: "refused", field: null, message: "The refund could not be checked. Nothing was saved. Try again in a moment." }
  }
}
