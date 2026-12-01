# 10. A paying child takes a seat in five steps

Date: 2026-12-01

## Status

Accepted. The owner approved the Seat Map Build 2 prototype (v3) and set the order on #590, and answered the design note's questions on 2026-12-01. The design is the C0 note on #590 and the lead's decisions there, which win where the two differ. The rules came in `20270217100100_seat_calls.sql` (C1a: the 50 limit, calls, orange seats, Lost seats) and `20270220100100_seat_claim.sql` (C1b: the claim). Amends [ADR 0008](0008-seats-are-held-in-streams.md), where a school-fee payment was refused whenever no stream had a free seat, and [ADR 0009](0009-current-students-are-leads-that-hold-a-seat-without-a-payment.md), where a current student held a seat until removed.

## Context

Current students hold their seats with no payment (ADR 0009), so a class can fill before any new family pays. A family who pays had no seat while a current student whose parent may never pay kept one. The owner wants a payment to take a seat in a fixed order, the rooms to hold up to 50, and a fully paid seat never to go.

## Decision

**The order.** A school-fee payment that gives the child a Seat priority, or adds to one while the child waits, takes the first of these:

1. An empty seat in a stream that takes the child.
2. From the day after the first instalment's due date: an orange seat (a current student with no Seat priority) whose parent gave no date when called, or missed the date they gave. The one that could go earliest goes first, then by stream order. A seat nobody called about, or with a date still to come, stays. The deposit is enough.
3. A place over the seats of the stream that takes the child with the fewest children, ties by stream order, up to 50 in a stream. Children with a Seat priority who already wait in the class take these places first, one at a time, each in the stream with the fewest children that takes them: a newcomer never jumps the queue into an over place.
4. When every stream that takes the child has 50, the waiting children seated first counted: only a payment that makes the child Full. It takes the seat of the child who paid the smallest share of their School fee (Total paid ÷ School fee, Pre-Form One fee left out); when equal, the one who paid last; when equal, the higher Admission Number. The digits are random, so this last step is only a stable tie-break. A padlocked seat (Full, Fee waived included), an orange seat and, from the Academic-year start, an Enrolled child's seat never go.
5. Otherwise the payment is refused, `needs_new_stream`, and the whole payment rolls back.

A payment that gives no priority books nothing: it is kept while a seat is empty for the child and refused otherwise. It never takes an orange seat or goes over the seats. A Pre-Form One fee never claims. A placed child, a current student included, is never moved by their own payment. A child who already waited (a priority, or a current student who has not lost their seat) is never refused: when nothing fits, the payment is kept and they go on waiting.

**Who loses a seat.** An orange seat's child holds no seat afterwards and goes on Lost seats; in that class and year they lose the current-student first rank for good, even once placed again, and come back only by paying, like any late payer. A move to another class or year starts clean there; a move back finds the seat lost again. The whole fee's loser keeps their priority, waits for a seat in the class and goes on Lost seats. `lost_seats` records the stream, who took it and with which payment.

**One reading, then one write.** `seat_claim_plan` is the one reading of what a payment does to the seats. The review reads it through `seat_claim_outlook` before the payment exists; `record_school_fee_payment` reads it again after the payment and the seat sync, under the school-wide seat lock, and `claim_seat` writes what it says. Two payments therefore take turns: neither can take the 50th place or the same orange seat twice.

**Review and record must agree.** The record call carries the case the review showed and the child who would lose a seat. If they differ under the lock, the payment is refused `seat_outcome_changed` and staff review again. A call that sends no case accepts no seat move: a waiting child goes on waiting, and anything that would seat a child over the seats or cost one a seat is refused. Staff never confirm "an empty seat" and silently cost a family theirs.

**A busy child refuses, never waits.** The claim takes the row of the child who loses a seat with `skip locked`. When another transaction holds it, often that family paying right now, the payment is refused `seat_busy`. Waiting would deadlock with the lock order, and taking the next child could cost a seat to a family paying to keep it.

**Names follow leads.view.** The preview and the record name the child who would lose a seat only to staff with `leads.view`; everyone who records payments gets the Admission Number.

## Consequences

- A stream can hold more children than its seats, never more than 50. Seat reads count over places; the seat map counts its seats, not its desks.
- Every seat write by the claim records the cause `payment`, so the history of a child who lost a seat reads "A school-fee payment was recorded".
- Until the payment screens draw the cases (#590, C2), Record payment refuses a payment that would move a seat with the red note a full class shows, through one switch in `lib/seat-claim-gate.ts`.
- Refunds for a child who lost a seat, and the seat reads that draw the over row, follow in later slices of #590.
