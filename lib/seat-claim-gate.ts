import type { SeatClaim } from "@/lib/services/school-fee-payments"
import type { SeatOutlook } from "@/lib/services/streams"

// Who keeps a seat (#590). The database takes a seat in the owner's five
// steps since C1b, but Record payment draws the cases that move a seat only in
// C2. Until then this switch keeps Record payment as it was before Build 2: a
// child with no empty seat sees the red "No stream can take …" note, and a
// payment that would take an orange seat, go over the seats or take a seat
// with the whole fee is refused at review with that note (lead, 2026-12-01).
// C2 removes the switch, draws the four cases and sends the reviewed case
// with the payment (recordPayment's `expected`).
export const SEAT_CLAIM_SCREENS = false

/** Whether Record payment shows the red note and takes only a Pre-Form One fee. */
export function paymentBlocked(outlook: Pick<SeatOutlook, "blocked" | "noEmptySeat">): boolean {
  return SEAT_CLAIM_SCREENS ? outlook.blocked : outlook.noEmptySeat
}

/**
 * Whether the review refuses a payment with the red note: it would move a
 * seat, for a child who held none. A child already waiting keeps waiting,
 * as before, so their payment goes through.
 */
export function seatMoveRefused(seat: Pick<SeatClaim, "case" | "heldSeat">): boolean {
  return !SEAT_CLAIM_SCREENS && !seat.heldSeat && (seat.case === "orange" || seat.case === "over" || seat.case === "whole_fee")
}
