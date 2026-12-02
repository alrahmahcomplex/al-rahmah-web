import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass } from "./leads"
import type { Result } from "./result"
import type { StreamTakes } from "./streams"
import { noAccess, type NoAccess } from "./no-access"

// Calls about seats (#590): Follow-ups' Orange seats and Lost seats, and what
// a parent said when called. The database decides who is on each list and
// whether a call may be recorded (seat_call_queue, record_seat_call); this
// module only reads and translates.

/** An orange seat's state after the first instalment's due date. */
export type OrangeState = "not_called" | "promised" | "can_go"
export type OrangeOutcome = "pays_by_date" | "no_date"
export type LostOutcome = "whole_fee_by_date" | "pays_by_date" | "refund" | "leaves"
export type SeatCallKind = "orange" | "lost"
export type SeatCallOutcome = OrangeOutcome | LostOutcome

export type SeatCall<O extends SeatCallOutcome = SeatCallOutcome> = {
  id: string
  outcome: O
  /** YYYY-MM-DD; set for a date outcome. */
  promisedOn: string | null
  note: string | null
  calledAt: string
  calledByName: string | null
}

type Child = {
  leadId: string
  admissionNumber: string
  studentName: string
  year: number
  className: LeadClass
  stream: { id: string | null; label: string; takes: StreamTakes }
  parent: { name: string; phone: string } | null
}

export type OrangeSeatRow = Child & {
  state: OrangeState
  /** YYYY-MM-DD: the year's first instalment due date. */
  firstDue: string
  call: SeatCall<OrangeOutcome> | null
}

export type LostSeatRow = Child & {
  lostSeatId: string
  currentStudent: boolean
  lostAt: string
  /** The family has money to give back (net Total paid above zero). */
  paid: boolean
  /** Net Total paid in TZS; null for staff who may not view payments. */
  totalPaid: number | null
  call: SeatCall<LostOutcome> | null
}

export type SeatCallQueue = {
  orange: OrangeSeatRow[]
  lost: LostSeatRow[]
  /** Rows of both lists with no call yet. */
  waitingCalls: number
}

type CallRow = {
  id: string
  outcome: string
  promised_on: string | null
  note: string | null
  called_at: string
  called_by_name: string | null
}

type ChildRow = {
  lead_id: string
  admission_number: string
  student_name: string
  enrollment_year: number
  class_name: LeadClass
  stream_id: string | null
  stream_label: string | null
  stream_takes: StreamTakes
  parent_name: string | null
  parent_phone: string | null
}

type QueueRow = {
  orange: (ChildRow & { state: string; first_due: string; call: CallRow | null })[]
  lost: (ChildRow & {
    lost_seat_id: string
    current_student: boolean
    lost_at: string
    paid: boolean
    total_paid: number | string | null
    call: CallRow | null
  })[]
  waiting_calls: number
}

function toCall<O extends SeatCallOutcome>(row: CallRow | null): SeatCall<O> | null {
  if (!row) return null
  return {
    id: row.id,
    outcome: row.outcome as O,
    promisedOn: row.promised_on,
    note: row.note,
    calledAt: row.called_at,
    calledByName: row.called_by_name,
  }
}

function toChild(row: ChildRow): Child {
  return {
    leadId: row.lead_id,
    admissionNumber: row.admission_number,
    studentName: row.student_name,
    year: row.enrollment_year,
    className: row.class_name,
    stream: { id: row.stream_id, label: row.stream_label ?? "", takes: row.stream_takes },
    parent: row.parent_name && row.parent_phone ? { name: row.parent_name, phone: row.parent_phone } : null,
  }
}

const ORANGE_STATES: ReadonlySet<string> = new Set<OrangeState>(["not_called", "promised", "can_go"])

/** Both lists, for staff who may view applicants. */
export async function getSeatCallQueue(supabase: SupabaseClient): Promise<Result<SeatCallQueue, "forbidden" | "unavailable">> {
  const { data, error } = await supabase.rpc("seat_call_queue")
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    console.error("Could not read the calls about seats", error)
    return { ok: false, error: "unavailable" }
  }
  const queue = data as QueueRow
  return {
    ok: true,
    data: {
      orange: queue.orange
        .filter((row) => ORANGE_STATES.has(row.state))
        .map((row) => ({ ...toChild(row), state: row.state as OrangeState, firstDue: row.first_due, call: toCall<OrangeOutcome>(row.call) })),
      lost: queue.lost.map((row) => ({
        ...toChild(row),
        lostSeatId: row.lost_seat_id,
        currentStudent: row.current_student,
        lostAt: row.lost_at,
        paid: row.paid,
        totalPaid: row.total_paid === null ? null : Number(row.total_paid),
        call: toCall<LostOutcome>(row.call),
      })),
      waitingCalls: Number(queue.waiting_calls),
    },
  }
}

export type RecordSeatCallInput = {
  leadId: string
  kind: SeatCallKind
  outcome: SeatCallOutcome
  /** YYYY-MM-DD for a date outcome, otherwise null. */
  promisedOn: string | null
  note: string | null
  /** One per save, so a retried save records the call once. */
  requestId: string
}

export type SeatCallField = "outcome" | "promised_on" | "note"

export type RecordSeatCallError =
  | { kind: "forbidden" }
  | { kind: "not-found" }
  | { kind: "invalid"; field: SeatCallField | null }
  // The application closed while the sheet was open.
  | { kind: "read-only" }
  // The seat is no longer orange, or the lost seat has closed.
  | { kind: "seat-gone" }
  | { kind: "conflict" }
  | { kind: "unavailable" }

const FIELDS: ReadonlySet<string> = new Set<SeatCallField>(["outcome", "promised_on", "note"])

function fieldOf(details: string | null | undefined): SeatCallField | null {
  try {
    const field = JSON.parse(details ?? "")?.field
    return typeof field === "string" && FIELDS.has(field) ? (field as SeatCallField) : null
  } catch {
    return null
  }
}

function callError(error: PostgrestError): RecordSeatCallError {
  switch (error.message) {
    case "not_permitted":
      return { kind: "forbidden" }
    case "not_found":
      return { kind: "not-found" }
    case "invalid":
      return { kind: "invalid", field: fieldOf(error.details) }
    case "lead_closed":
      return { kind: "read-only" }
    case "seat_gone":
      return { kind: "seat-gone" }
    case "conflict":
      return { kind: "conflict" }
  }
  if (error.code === "42501") return { kind: "forbidden" }
  // A lead id that isn't a uuid.
  if (error.code === "22P02") return { kind: "not-found" }
  console.error("Could not record the call", error)
  return { kind: "unavailable" }
}

/** Records what the parent said. Needs follow_ups.record. */
export async function recordSeatCall(
  supabase: SupabaseClient,
  input: RecordSeatCallInput,
): Promise<Result<{ id: string }, RecordSeatCallError> | NoAccess> {
  const { data, error } = await supabase.rpc("record_seat_call", {
    lead_id: input.leadId,
    kind: input.kind,
    outcome: input.outcome,
    promised_on: input.promisedOn,
    note: input.note,
    request_id: input.requestId,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: callError(error) }
  return { ok: true, data: { id: (data as { id: string }).id } }
}

/** A child's open lost seat, for their record (#590, C4). */
export type OpenLostSeat = {
  id: string
  className: LeadClass
  stream: { label: string; takes: StreamTakes }
  lostAt: string
  /**
   * orange: a current student's unpaid seat, who waits for no stream until
   * they pay; whole_fee: a seat taken by the whole fee, whose child waits for
   * a stream in the class.
   */
  rule: "orange" | "whole_fee"
  /** The latest call on this lost seat said the parent wants the money back. Null when it can't be read. */
  wantsRefund: boolean | null
}

/**
 * The child's open lost seat, or null when they hold none. Staff who may view
 * applicants or payments read lost seats; the calls need leads.view, so
 * without it no call says the parent wants the money back.
 */
export async function getOpenLostSeat(supabase: SupabaseClient, leadId: string): Promise<Result<OpenLostSeat | null, "unavailable">> {
  const { data, error } = await supabase
    .from("lost_seats")
    .select("id, class_name, stream_label, stream_takes, lost_at, rule")
    .eq("lead_id", leadId)
    .is("cleared_at", null)
    .maybeSingle()
  if (error) {
    console.error("Could not read a lead's lost seat", error)
    return { ok: false, error: "unavailable" }
  }
  if (!data) return { ok: true, data: null }
  const lost = data as {
    id: string
    class_name: LeadClass
    stream_label: string | null
    stream_takes: StreamTakes
    lost_at: string
    rule: OpenLostSeat["rule"]
  }
  const calls = await supabase
    .from("seat_calls")
    .select("outcome")
    .eq("lost_seat_id", lost.id)
    .order("recorded_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
  if (calls.error) console.error("Could not read the calls about a lost seat", calls.error)
  return {
    ok: true,
    data: {
      id: lost.id,
      className: lost.class_name,
      stream: { label: lost.stream_label ?? "", takes: lost.stream_takes },
      lostAt: lost.lost_at,
      rule: lost.rule,
      wantsRefund: calls.error ? null : (calls.data[0] as { outcome: string } | undefined)?.outcome === "refund",
    },
  }
}
