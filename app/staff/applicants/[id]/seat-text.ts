import type { LeadClass, StudentGender } from "@/lib/services/leads"
import type { SeatClaim, SeatLoser } from "@/lib/services/school-fee-payments"
import type { SeatOutlook, SeatStream, StreamTakes } from "@/lib/services/streams"
import { streamName } from "@/lib/services/streams"

import { formatShillings } from "../../fees/format"
import { dayMonth } from "../../follow-ups/seat-call-words"

// The applicant page's words about a child's seat once streams are on (#449,
// prototype v42, and the lead's answers of 2026-11-18). v42 shows a boy;
// the same sentences serve a girl, and a child with no Boy or girl answer is
// named by their first name, never he or she, since nobody knows which.

export type SeatChild = { studentName: string; gender: StudentGender | null; className: LeadClass }

type Words = { he: string; He: string; him: string; his: string; His: string }

export const firstName = (child: Pick<SeatChild, "studentName">) => child.studentName.trim().split(/\s+/)[0] ?? child.studentName

/** How a sentence names the child: he or she from the answer, else the first name. */
export function words(child: Pick<SeatChild, "studentName" | "gender">): Words {
  if (child.gender === "Boy") return { he: "he", He: "He", him: "him", his: "his", His: "His" }
  if (child.gender === "Girl") return { he: "she", He: "She", him: "her", his: "her", His: "Her" }
  const first = firstName(child)
  return { he: first, He: first, him: first, his: `${first}’s`, His: `${first}’s` }
}

const forNeed = (gender: StudentGender) => (gender === "Boy" ? "boys" : "girls")

/** "a new FORM 1 stream for boys", or "a new Mixed FORM 1 stream" for a child with no answer. */
function newStream(child: SeatChild) {
  return child.gender ? `${child.className} stream for ${forNeed(child.gender)}` : `Mixed ${child.className} stream`
}

const takesChild = (takes: StreamTakes, gender: StudentGender | null) =>
  takes === "Mixed" || (takes === "Boys" && gender === "Boy") || (takes === "Girls" && gender === "Girl")

/** "A seat is booked once the deposit is paid.", or once an amount is paid; none for a waived fee. */
export function bookedSentence(outlook: Pick<SeatOutlook, "booksAt" | "booksKind">): string | null {
  if (outlook.booksKind === "deposit") return "A seat is booked once the deposit is paid."
  if ((outlook.booksKind === "first_share" || outlook.booksKind === "full") && outlook.booksAt !== null) {
    return `A seat is booked once TZS ${formatShillings(outlook.booksAt)} is paid.`
  }
  return null
}

/** Where a payment would place the child: "His seat will be in FORM 1 C (Boys), the first stream for boys with a free seat." */
export function seatWillBe(child: SeatChild, stream: SeatStream): string {
  const name = streamName(stream.className, stream.label, stream.takes)
  const which = child.gender ? `the first stream for ${forNeed(child.gender)} with a free seat` : "the first Mixed stream with a free seat"
  return `${words(child).His} seat will be in ${name}, ${which}.`
}

const list = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)

/**
 * Why no stream can take the child, from the class's streams in order: each
 * stream that takes the child is full, each other one is for the other need.
 * "FORM 1 A (Girls) is for girls, and FORM 1 B (Boys) and FORM 1 C (Boys) are full."
 */
export function whyNoStream(child: SeatChild, streams: readonly { label: string; takes: StreamTakes; position: number }[]): string {
  const groups: { reason: string; names: string[] }[] = []
  for (const stream of streams.toSorted((a, b) => a.position - b.position)) {
    const reason = takesChild(stream.takes, child.gender) ? "full" : `for ${stream.takes.toLowerCase()}`
    const name = streamName(child.className, stream.label, stream.takes)
    const group = groups.find((g) => g.reason === reason)
    if (group) group.names.push(name)
    else groups.push({ reason, names: [name] })
  }
  const parts = groups.map((g) => `${list(g.names)} ${g.names.length === 1 ? "is" : "are"} ${g.reason}`)
  if (parts.length === 0) return ""
  const last = parts.length > 1 ? (groups.some((g) => g.names.length > 1) ? ", and " : " and ") : ""
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")}${last}${parts[parts.length - 1]}` : parts[0]}.`
}

/** The red note on Record payment: its bold lead and the rest. */
export function blockedNote(child: SeatChild, streams: readonly { label: string; takes: StreamTakes; position: number }[]) {
  const w = words(child)
  const why = whyNoStream(child, streams)
  const fix = child.gender
    ? `A new ${newStream(child)} must be opened before ${w.his} school fee can be recorded.`
    : `A new ${newStream(child)} must be opened, or ${firstName(child)}’s Boy or girl answer given, before ${firstName(child)}’s school fee can be recorded.`
  return { title: `No stream can take ${w.him} yet.`, text: [why, fix].filter(Boolean).join(" ") }
}

/** A child holding a Seat priority with no seat: "He will wait until a FORM 1 stream for boys opens or a seat frees. …" */
export function waitingNote(child: SeatChild) {
  const w = words(child)
  const keeps = child.gender ? `${w.He} keeps ${w.his} Seat priority` : `${w.He} keeps the Seat priority`
  return {
    title: `No stream can take ${w.him} yet.`,
    text: `${w.He} will wait until a ${child.gender ? newStream(child) : `Mixed ${child.className} stream`} opens or a seat frees. ${keeps} and can keep paying.`,
  }
}

/** After a payment that places the child: "First instalment recorded." and the stream. */
export function placedNote(priority: string, stream: SeatStream) {
  return { title: `${priority} recorded.`, stream: streamName(stream.className, stream.label, stream.takes) }
}

/**
 * After a payment below what books the seat (Q33 A): it is recorded and books
 * nothing; the next payment waits if another child takes the seat first.
 */
export function belowBookingNote(
  child: SeatChild,
  { amount, totalPaid, booksAt, booksKind, wouldTake }: { amount: number; totalPaid: number; booksAt: number; booksKind: "deposit" | "first_share" | "full"; wouldTake: SeatStream | null },
) {
  const w = words(child)
  const first = firstName(child)
  const booked = bookedSentence({ booksAt, booksKind }) ?? ""
  const of = booksKind === "deposit" ? `the ${formatShillings(booksAt)} deposit` : `the ${formatShillings(booksAt)} that books the seat`
  const other = wouldTake?.takes === "Boys" ? "boy" : wouldTake?.takes === "Girls" ? "girl" : "child"
  const pays = booksKind === "deposit" ? "pays the deposit first" : "pays first"
  return {
    title: `TZS ${formatShillings(amount)} recorded. ${booked}`.trim(),
    text:
      `${first} has paid ${formatShillings(totalPaid)} of ${of}, so ${w.he} has no seat yet. ` +
      `If another ${other} ${pays} and takes the last seat, ${first}’s next payment waits until a stream has room. ` +
      `The ${formatShillings(amount)} stays recorded either way.`,
  }
}

/** The warning before a Boy or girl correction moves a placed child. Pronouns follow the new answer. */
export function genderMoveWarning(
  child: Pick<SeatChild, "studentName" | "className">,
  gender: StudentGender,
  { placed, wouldTake }: { placed: SeatStream; wouldTake: SeatStream | null },
) {
  const w = words({ studentName: child.studentName, gender })
  const from = streamName(placed.className, placed.label, placed.takes)
  return {
    title: `This moves ${w.him} out of ${from}.`,
    text: wouldTake
      ? `${w.He} takes a seat in ${streamName(wouldTake.className, wouldTake.label, wouldTake.takes)}, the first stream for ${forNeed(gender)} with a free seat.`
      : `No ${child.className} stream for ${forNeed(gender)} has a free seat, so ${w.he} waits for a stream.`,
  }
}

/** The note under a Boy or girl answer not given yet. */
export function noAnswerNote(child: SeatChild, classStreams: readonly { takes: StreamTakes }[] | null): string {
  const first = firstName(child)
  const allMixed = classStreams !== null && classStreams.length > 0 && classStreams.every((s) => s.takes === "Mixed")
  return `Without an answer ${first} fits Mixed streams only.${allMixed ? ` Every ${child.className} stream is Mixed, so nothing changes for ${first} today.` : ""}`
}

/** The hint in the Boy or girl sheet. */
export function genderHint(child: Pick<SeatChild, "studentName" | "gender">): string {
  const where = child.gender ? `${words(child).his} record` : "the record"
  return `Saved on ${where}. A Boy or girl answer can be changed but not cleared.`
}

// ---------------------------------------------------------------------------
// Who keeps a seat (#590, prototype "Seat Map Build 2" v3, Record a payment;
// the lead's word answers of 2026-12-01). Names in capitals; the child who
// loses a seat by Admission Number for staff who may not view leads.
// ---------------------------------------------------------------------------

/** The paying child's first name in capitals: "HASSANI". */
export const firstNameCaps = (child: Pick<SeatChild, "studentName">) => firstName(child).toUpperCase()

/** "for boys in FORM 1", or "in FORM 1" for a child with no Boy or girl answer. */
function sideOf(child: Pick<SeatChild, "gender" | "className">): string {
  return child.gender ? `for ${forNeed(child.gender)} in ${child.className}` : `in ${child.className}`
}

/** "Every FORM 1 stream for boys has 50 students." */
function everyAtFifty(child: Pick<SeatChild, "gender" | "className">): string {
  return `Every ${child.className} stream${child.gender ? ` for ${forNeed(child.gender)}` : ""} has 50 students.`
}

/** The child who loses a seat: their name in capitals, or their Admission Number. */
export function loserName(loser: Pick<SeatLoser, "studentName" | "admissionNumber">): string {
  return loser.studentName ? loser.studentName.toUpperCase() : loser.admissionNumber
}

type Claimed = Pick<SeatClaim, "case" | "stream" | "overBy" | "loser">

/**
 * The orange note at review when the payment moves a seat; null for any
 * other case. Orange seat: "No empty seat for boys in FORM 1. This payment
 * takes the orange seat of X. Their parent gave no date on 2 Dec." Over:
 * "No empty seat for boys in FORM 1, and no orange seat can go. HASSANI goes
 * over the seats of FORM 1 C (Boys), the stream with the fewest students."
 * Whole fee: "Every FORM 1 stream for boys has 50 students. This payment of
 * the whole fee takes the seat of X, who paid least: TZS 200,000 of TZS
 * 2,200,000."
 */
export function seatMoveNote(child: SeatChild, claim: Claimed): string | null {
  const noEmpty = `No empty seat ${sideOf(child)}`
  if (claim.case === "orange" && claim.loser) {
    const { call, callOn } = claim.loser
    const said =
      call === "missed" && callOn ? ` Their parent missed the date, ${dayMonth(callOn)}.` : call === "no_date" && callOn ? ` Their parent gave no date on ${dayMonth(callOn)}.` : ""
    return `${noEmpty}. This payment takes the orange seat of ${loserName(claim.loser)}.${said}`
  }
  if (claim.case === "over" && claim.stream) {
    const { className, label, takes } = claim.stream
    return `${noEmpty}, and no orange seat can go. ${firstNameCaps(child)} goes over the seats of ${streamName(className, label, takes)}, the stream with the fewest students.`
  }
  if (claim.case === "whole_fee" && claim.loser) {
    const { totalPaid, schoolFee } = claim.loser
    const paid = totalPaid !== null && schoolFee !== null ? `: TZS ${formatShillings(totalPaid)} of TZS ${formatShillings(schoolFee)}` : ""
    return `${everyAtFifty(child)} This payment of the whole fee takes the seat of ${loserName(claim.loser)}, who paid least${paid}.`
  }
  return null
}

/** The review's "Stream after" for a child going over the seats: "41 of 40 seats · a stream holds up to 50". */
export function overLine(stream: { seats: number }, overBy: number): string {
  return `${stream.seats + overBy} of ${stream.seats} seats · a stream holds up to 50`
}

/**
 * The red note when a payment is refused because no step of the seat order
 * takes it. At 50: "Every FORM 1 stream for boys has 50 students. Only the
 * whole fee, TZS 2,200,000, can take a seat now." (the balance). Below what
 * books a seat, with no empty seat: "No empty seat for boys in FORM 1. Only
 * the deposit, TZS 300,000, or more can take a seat now."
 */
export function atFiftyNote(child: SeatChild, balance: number): string {
  return `${everyAtFifty(child)} Only the whole fee, TZS ${formatShillings(balance)}, can take a seat now.`
}

export function belowDepositNote(child: SeatChild, outlook: Pick<SeatOutlook, "booksAt" | "booksKind">): string {
  const amount = outlook.booksAt === null ? "" : outlook.booksKind === "deposit" ? `the deposit, TZS ${formatShillings(outlook.booksAt)}, ` : `TZS ${formatShillings(outlook.booksAt)} `
  return `No empty seat ${sideOf(child)}. Only ${amount || "the deposit "}or more can take a seat now.`
}

/** What the note after a payment needs: the case, where the child sits, and who lost a seat. */
export type SeatMove = {
  case: SeatClaim["case"]
  stream: Pick<NonNullable<SeatClaim["stream"]>, "className" | "label" | "takes"> | null
  loser: Pick<SeatLoser, "studentName" | "admissionNumber"> | null
}

/**
 * After a payment that moved a seat: "HASSANI has a seat in FORM 1 C (Boys).
 * X goes to Lost seats on Follow-ups.", or for over the seats "HASSANI has a
 * seat in FORM 1 C (Boys), over its seats." Null for any other case.
 */
export function seatMovedText(child: Pick<SeatChild, "studentName">, claim: SeatMove): string | null {
  if (!claim.stream) return null
  const where = streamName(claim.stream.className, claim.stream.label, claim.stream.takes)
  if (claim.case === "over") return `${firstNameCaps(child)} has a seat in ${where}, over its seats.`
  if ((claim.case === "orange" || claim.case === "whole_fee") && claim.loser) {
    return `${firstNameCaps(child)} has a seat in ${where}. ${loserName(claim.loser)} goes to Lost seats on Follow-ups.`
  }
  return null
}

/** Every stream that takes the child holds 50: only the whole fee can take a seat. */
export function everyStreamAtFifty(child: Pick<SeatChild, "gender">, streams: readonly { takes: StreamTakes; placed: number }[]): boolean {
  const taking = streams.filter((s) => takesChild(s.takes, child.gender))
  return taking.length > 0 && taking.every((s) => s.placed >= 50)
}
