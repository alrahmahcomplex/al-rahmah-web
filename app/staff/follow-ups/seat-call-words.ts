import type { TagTone } from "@/components/kit"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import type { LostSeatRow, OrangeOutcome, OrangeSeatRow, SeatCall, SeatCallKind, SeatCallOutcome } from "@/lib/services/seat-calls"
import type { StreamSeat } from "@/lib/services/stream-seats"
import { streamName } from "@/lib/services/streams"

import { tzs } from "../agents/discount-outcome"
import { displayPhone } from "../re-applications/format"

// The words of Follow-ups' Orange seats and Lost seats and of Record the
// call (#590, prototype Seat Map Build 2 v3).

/** "15 Dec": a day this year or next, as the chips say it. */
export function dayMonth(date: string): string {
  return formatDate(date).replace(/ \d{4}$/, "")
}

/** "3 calls about seats are waiting." */
export function waitingText(count: number): string {
  return count === 1 ? "1 call about a seat is waiting." : `${count} calls about seats are waiting.`
}

/** Orange seats' caption, with the first instalment's due date of the years listed. */
export function orangeCaption(rows: readonly Pick<OrangeSeatRow, "firstDue">[]): string {
  const dates = [...new Set(rows.map((row) => row.firstDue))].sort().map(formatDate)
  return `Current students who did not pay by ${dates.join(" or ")}, in a class with no empty seat.`
}

export const LOST_CAPTION = "Their seat went to another family. Call the parent."

type Chip = { text: string; tone: TagTone }

type OrangeCall = Pick<SeatCall<OrangeOutcome>, "outcome" | "promisedOn">

/** The latest call on an orange seat. */
export function orangeChip(row: { state: OrangeSeatRow["state"]; call: OrangeCall | null }): Chip {
  if (row.state === "not_called" || !row.call) return { text: "Not called", tone: "line" }
  if (row.state === "promised" && row.call.promisedOn) return { text: `Pays by ${dayMonth(row.call.promisedOn)}`, tone: "ok" }
  if (row.call.outcome === "pays_by_date" && row.call.promisedOn)
    return { text: `Missed ${dayMonth(row.call.promisedOn)} · seat can go`, tone: "wait" }
  return { text: "No date · seat can go", tone: "wait" }
}

/**
 * An orange seat on a stream's seat map, as orangeChip reads it, from the
 * seat's call state (stream_seats). Only a seat on Follow-ups' Orange seats,
 * or one with a call recorded, so a promise stays in sight (lead,
 * 2026-12-01); null for any other seat, and while the first instalment's due
 * date protects it.
 */
export function streamSeatCall(
  seat: Pick<StreamSeat, "kind" | "callState" | "promisedOn" | "onFollowUps">,
): { state: OrangeSeatRow["state"]; call: OrangeCall | null } | null {
  if (seat.kind !== "occupied" || seat.callState === null || seat.callState === "protected") return null
  if (seat.callState === "not_called") return seat.onFollowUps ? { state: "not_called", call: null } : null
  if (seat.callState === "promised") return { state: "promised", call: { outcome: "pays_by_date", promisedOn: seat.promisedOn } }
  // can_go: a date that has passed, or no date at all.
  return { state: "can_go", call: seat.promisedOn ? { outcome: "pays_by_date", promisedOn: seat.promisedOn } : { outcome: "no_date", promisedOn: null } }
}

/** The latest call on a lost seat. */
export function lostChip(row: Pick<LostSeatRow, "call">): Chip {
  const call = row.call
  if (!call) return { text: "Not called", tone: "line" }
  switch (call.outcome) {
    case "whole_fee_by_date":
      return { text: `Pays the whole fee by ${dayMonth(call.promisedOn ?? "")}`, tone: "ok" }
    case "pays_by_date":
      return { text: `Pays by ${dayMonth(call.promisedOn ?? "")}`, tone: "ok" }
    case "refund":
      return { text: "Wants the money back", tone: "wait" }
    case "leaves":
      return { text: "Leaves the school", tone: "wait" }
  }
}

/** "FORM 1 B (Girls)", or the class alone when the stream has no label. */
export function rowStream(row: Pick<OrangeSeatRow, "className" | "stream">): string {
  return streamName(row.className, row.stream.label, row.stream.takes)
}

/** "AMINA SAIDI MRISHO, +255 712 555 014" (names always in capitals), or "No parent on file". */
export function parentText(parent: OrangeSeatRow["parent"]): string {
  return parent ? `${parent.name.toUpperCase()}, ${displayPhone(parent.phone)}` : "No parent on file"
}

/** What a lost row says about the money: what was paid, or that a current student paid nothing. */
export function lostMoney(row: Pick<LostSeatRow, "paid" | "totalPaid" | "currentStudent">): string | null {
  if (row.totalPaid !== null && row.totalPaid > 0) return `Paid ${tzs(row.totalPaid)}`
  if (row.paid) return "Paid"
  return row.currentStudent ? "Current student, nothing paid" : null
}

/** A lost row's caption: "FORM 1 C (Boys) · Lost 2 Dec · Paid TZS 200,000 · SAIDI HEMEDI KOMBO, +255 745 990 213". */
export function lostCaption(row: LostSeatRow): string {
  const lostOn = dayMonth(tanzaniaToday(new Date(row.lostAt)))
  return [rowStream(row), `Lost ${lostOn}`, lostMoney(row), parentText(row.parent)].filter(Boolean).join(" · ")
}

export type CallChoice = { value: SeatCallOutcome; label: string; dated: boolean; note: string }

const CHOICE: Record<string, CallChoice> = {
  orangeDate: { value: "pays_by_date", label: "Will pay by a date", dated: true, note: "The seat stays until that day." },
  noDate: { value: "no_date", label: "Gave no date", dated: false, note: "The seat can go to a family who pays." },
  wholeFee: { value: "whole_fee_by_date", label: "Will pay the whole fee", dated: true, note: "The whole fee takes a seat again." },
  refund: {
    value: "refund",
    label: "Wants the money back",
    dated: false,
    note: "The Accountant records the refund. The application then closes.",
  },
  lostDate: { value: "pays_by_date", label: "Will pay by a date", dated: true, note: "When they pay, they go over the seats, up to 50." },
}

/** What the parent may have said, by list: a lost row's choices follow whether money was paid. */
export function callChoices(kind: SeatCallKind, lost?: Pick<LostSeatRow, "paid" | "currentStudent" | "year">): CallChoice[] {
  if (kind === "orange") return [CHOICE.orangeDate, CHOICE.noDate]
  if (lost?.paid) return [CHOICE.wholeFee, CHOICE.refund]
  if (lost?.currentStudent)
    return [
      CHOICE.lostDate,
      { value: "leaves", label: "Leaves the school", dated: false, note: `A head of school removes the student from ${lost.year}.` },
    ]
  return [CHOICE.wholeFee]
}

/** What Save answers when the database refuses, in the follow-up sheets' words. */
export function callRefusal(kind: string, field: string | null): string {
  switch (kind) {
    case "forbidden":
      return "Your role can't record calls."
    case "invalid":
      if (field === "promised_on") return "Pick a day from today up to one year ahead."
      if (field === "note") return "Keep the note to 500 characters."
      return "Choose what the parent said."
    case "read-only":
      return "This application is closed, so the call can't be saved."
    case "seat-gone":
      return "This seat has changed since the page opened. Nothing was saved. Reload the page."
    case "conflict":
      return "This call was already saved with other details. Reload the page to see it."
    case "not-found":
      return "This application could not be found. Reload the page."
    default:
      return "The call could not be saved. Nothing was changed. Try again in a moment."
  }
}
