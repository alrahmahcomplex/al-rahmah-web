import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { getLeadFee } from "@/lib/services/lead-fees"
import { getLead } from "@/lib/services/leads"
import type { ExpectedSeat, RecordablePaymentType, SeatClaim, SeatPriority } from "@/lib/services/school-fee-payments"
import type { StaffMember } from "@/lib/services/staff-auth"
import { getSeatOutlook, getYearStreams, streamName, type SeatOutlook, type Stream } from "@/lib/services/streams"

import { paymentRefusal, type PaymentRefusal, type SeatNote, type SeatReview, type StreamAsk } from "./payment-outcome"
import {
  atFiftyNote,
  belowBookingNote,
  belowDepositNote,
  blockedNote,
  everyStreamAtFifty,
  overLine,
  placedNote,
  seatMovedText,
  seatMoveNote,
  type SeatChild,
  type SeatMove,
} from "./seat-text"

// What Record payment reads about a child's seat in streams (#449, v42): the child and their class's streams for the red note, and the seat
// before and after a payment for the note that follows it.

/** The child and their class's streams this year, or null when either can't be read. */
export async function seatChild(supabase: SupabaseClient, leadId: string): Promise<{ child: SeatChild; year: number; streams: Stream[] } | null> {
  const lead = await getLead(supabase, leadId)
  if (!lead.ok) return null
  const year = await getYearStreams(supabase, lead.data.enrollmentYear)
  if (!year.ok) return null
  return {
    child: { studentName: lead.data.studentName, gender: lead.data.gender, className: lead.data.className },
    year: lead.data.enrollmentYear,
    streams: year.data.classes.find((c) => c.className === lead.data.className)?.streams ?? [],
  }
}

/** A payment refused because no stream can take the child: v42's red note, read now. */
export async function noClassRefusal(supabase: SupabaseClient, leadId: string, doing: "checked" | "recorded"): Promise<PaymentRefusal> {
  const read = await seatChild(supabase, leadId)
  if (!read) return paymentRefusal("needs_new_stream", doing)
  const note = blockedNote(read.child, read.streams)
  return { status: "refused", field: null, message: `${note.title} ${note.text}` }
}

/** The seat before a school-fee payment in a class with streams; null otherwise or when unread. */
export async function seatBefore(supabase: SupabaseClient, leadId: string, type: RecordablePaymentType): Promise<SeatOutlook | null> {
  if (type === "pre_form_one_fee") return null
  const outlook = await getSeatOutlook(supabase, leadId)
  return outlook.ok && outlook.data.hasStreams ? outlook.data : null
}

/**
 * The note after a school-fee payment: the stream it placed the child in, or,
 * for a payment below what books the seat, that it booked nothing. Null for
 * any other payment, so the plain message shows.
 */
export async function seatAfter(supabase: SupabaseClient, leadId: string, before: SeatOutlook | null, amount: number | null): Promise<SeatNote | null> {
  if (!before) return null
  const after = await getSeatOutlook(supabase, leadId)
  if (!after.ok) return null
  const now = after.data
  if (now.placed && !before.placed && now.priority) {
    const placed = placedNote(now.priority, now.placed)
    return { tone: "good", title: placed.title, text: "Placed automatically in", stream: placed.stream }
  }
  if (!now.placed && now.priority === null && amount !== null && now.booksAt !== null && now.booksKind !== null && now.booksKind !== "waived") {
    const read = await seatChild(supabase, leadId)
    if (!read) return null
    const below = belowBookingNote(read.child, {
      amount,
      totalPaid: now.totalPaid,
      booksAt: now.booksAt,
      booksKind: now.booksKind,
      wouldTake: now.wouldTake,
    })
    return { tone: "info", title: below.title, text: below.text }
  }
  return null
}

const MANAGES_STREAMS = "academic_years.manage"

/** The child's request for a new stream, for staff who may not open one; null for the Manager. */
function requestAsk(staff: StaffMember, leadId: string, child: SeatChild, outlook: SeatOutlook | null): Extract<StreamAsk, { kind: "request" }> | null {
  if (staff.permissions.includes(MANAGES_STREAMS)) return null
  return {
    kind: "request",
    leadId,
    className: child.className,
    need: child.gender === "Boy" ? "Boys" : child.gender === "Girl" ? "Girls" : null,
    alreadySent: outlook?.request != null && outlook.request.resolvedAt === null,
  }
}

/**
 * A payment refused because no step of the seat order takes it (#590): the
 * red note of v42 when not even the whole fee could seat the child; at 50,
 * that only the whole fee (the balance) can, with the Manager's new stream;
 * below what books a seat with no empty seat, that only the deposit or more
 * can. Read now, so it says what is true when it shows.
 */
export async function seatRefusal(
  supabase: SupabaseClient,
  leadId: string,
  staff: StaffMember,
  doing: "checked" | "recorded",
): Promise<PaymentRefusal> {
  const [read, outlook, fee] = await Promise.all([seatChild(supabase, leadId), getSeatOutlook(supabase, leadId), getLeadFee(supabase, leadId)])
  if (!read || !outlook.ok) return paymentRefusal("needs_new_stream", doing)
  const { child, year, streams } = read
  if (outlook.data.blocked) {
    const note = blockedNote(child, streams)
    return { status: "refused", field: null, message: `${note.title} ${note.text}` }
  }
  if (everyStreamAtFifty(child, streams) && fee.ok && fee.data.kind === "fee") {
    const ask: StreamAsk =
      requestAsk(staff, leadId, child, outlook.data) ?? {
        kind: "open",
        leadId,
        studentName: child.studentName,
        year,
        className: child.className,
        streams,
        need: child.gender === "Boy" ? "Boys" : child.gender === "Girl" ? "Girls" : "Mixed",
      }
    return { status: "refused", field: null, message: atFiftyNote(child, fee.data.balance), ask }
  }
  return { status: "refused", field: null, message: belowDepositNote(child, outlook.data) }
}

/** What the review says about a payment that moves a seat (#590); null for any other case, or when the child can't be read. */
export async function seatReview(supabase: SupabaseClient, leadId: string, staff: StaffMember, claim: SeatClaim): Promise<SeatReview | null> {
  if (claim.case !== "orange" && claim.case !== "over" && claim.case !== "whole_fee") return null
  const read = await seatChild(supabase, leadId)
  const note = read && seatMoveNote(read.child, claim)
  if (!read || !note || !claim.stream) return null
  const stream = streamName(claim.stream.className, claim.stream.label, claim.stream.takes)
  if (claim.case === "over") {
    const outlook = await getSeatOutlook(supabase, leadId)
    return {
      note,
      over: { stream, overBy: claim.overBy, line: overLine(claim.stream, claim.overBy) },
      seat: null,
      ask: requestAsk(staff, leadId, read.child, outlook.ok ? outlook.data : null),
    }
  }
  return { note, over: null, seat: stream, ask: null }
}

/**
 * The note after a payment that moved a seat (#590); null for any other case.
 * A retry of a payment already recorded gets no plan back from the database,
 * so the note is rebuilt from the case the review sent (the first attempt
 * matched it, or nothing was recorded), the stream the child sits in now and
 * the child who lost the seat.
 */
export async function seatMovedNote(
  supabase: SupabaseClient,
  leadId: string,
  claim: SeatClaim | null,
  priority: SeatPriority | null,
  expected: ExpectedSeat | null,
): Promise<SeatNote | null> {
  if (!priority) return null
  const lead = await getLead(supabase, leadId)
  if (!lead.ok) return null
  const moved = claim ?? (await rebuiltClaim(supabase, leadId, expected))
  const text = moved && seatMovedText(lead.data, moved)
  return text ? { tone: "good", title: `${priority} recorded.`, text } : null
}

async function rebuiltClaim(supabase: SupabaseClient, leadId: string, expected: ExpectedSeat | null): Promise<SeatMove | null> {
  if (!expected || (expected.case !== "orange" && expected.case !== "over" && expected.case !== "whole_fee")) return null
  const outlook = await getSeatOutlook(supabase, leadId)
  if (!outlook.ok || !outlook.data.placed) return null
  let loser: SeatMove["loser"] = null
  if (expected.loserLeadId) {
    const lost = await getLead(supabase, expected.loserLeadId)
    if (!lost.ok) return null
    loser = { studentName: lost.data.studentName, admissionNumber: lost.data.admissionNumber }
  }
  return { case: expected.case, stream: outlook.data.placed, loser }
}
