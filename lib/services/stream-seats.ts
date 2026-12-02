import type { SupabaseClient } from "@supabase/supabase-js"

import { noAccess, type NoAccess } from "./no-access"
import type { Result } from "./result"

// One stream's seats, desk by desk (#581, the seat map): who holds each seat
// and how much of the fee is paid, for staff who may view payments. Names
// come only for staff who may also view leads. This is the one read of a
// seat's kind; slice B adds current students (kind "occupied") inside the
// database function, so the screens need no change. Who sits over the seats
// and an orange seat's call come from the same read (#590, C1d).

export type SeatKindHeld = "occupied" | "booked" | "taken"

/**
 * Where an orange seat (kind "occupied") stands with its calls (#590):
 * protected until the day after the first instalment's due date; then not
 * called, promised (a date still to come) or can go (no date, or the date
 * was missed).
 */
export type SeatCallState = "protected" | "not_called" | "promised" | "can_go"

export type StreamSeat = {
  /** The desk, from 1 at the front left, in booking order. */
  seat: number
  leadId: string
  admissionNumber: string
  /** Null for staff who may not view leads. */
  studentName: string | null
  kind: SeatKindHeld
  /** The whole school fee is paid (Seat priority Full). */
  locked: boolean
  currentStudent: boolean
  bookedOn: string | null
  paid: number
  schoolFee: number | null
  /** The seat is numbered above the stream's seats: the child sits over the seats (#590). */
  over: boolean
  /** An orange seat's call; null for every other seat. */
  callState: SeatCallState | null
  /** YYYY-MM-DD: the date the latest call gave. Past for a missed date. */
  promisedOn: string | null
  /** An orange seat's parent on file, whom Record the call names; null without leads.view, or with none on file. */
  parent: { name: string; phone: string } | null
  /** The orange seat is on Follow-ups' Orange seats: it could go to the next payer. */
  onFollowUps: boolean
}

export type StreamSeatsError = "forbidden" | "not_found" | "unavailable"

type Row = {
  seat: number
  lead_id: string
  admission_number: string
  student_name: string | null
  kind: string
  locked: boolean
  current_student: boolean
  booked_on: string | null
  paid: number | string
  school_fee: number | null
  // Absent from a database without #590 C1d yet.
  over?: boolean
  call_state?: string | null
  promised_on?: string | null
  parent_name?: string | null
  parent_phone?: string | null
  on_follow_ups?: boolean
}

const KINDS: ReadonlySet<string> = new Set<SeatKindHeld>(["occupied", "booked", "taken"])
const CALL_STATES: ReadonlySet<string> = new Set<SeatCallState>(["protected", "not_called", "promised", "can_go"])

export async function getStreamSeats(supabase: SupabaseClient, streamId: string): Promise<Result<StreamSeat[], StreamSeatsError> | NoAccess> {
  const { data, error } = await supabase.rpc("stream_seats", { stream_id: streamId })
  // A stream of a class in a school the caller may not see.
  const denied = noAccess(error)
  if (denied) return denied
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "stream_not_found" || error.code === "22P02") return { ok: false, error: "not_found" }
    console.error("Could not read the stream's seats", error)
    return { ok: false, error: "unavailable" }
  }
  return {
    ok: true,
    data: (data as Row[]).map((row) => ({
      seat: row.seat,
      leadId: row.lead_id,
      admissionNumber: row.admission_number,
      studentName: row.student_name,
      kind: KINDS.has(row.kind) ? (row.kind as SeatKindHeld) : "taken",
      locked: row.locked,
      currentStudent: row.current_student,
      bookedOn: row.booked_on,
      paid: Number(row.paid),
      schoolFee: row.school_fee,
      over: row.over ?? false,
      callState: row.call_state != null && CALL_STATES.has(row.call_state) ? (row.call_state as SeatCallState) : null,
      promisedOn: row.promised_on ?? null,
      parent: row.parent_name && row.parent_phone ? { name: row.parent_name, phone: row.parent_phone } : null,
      onFollowUps: row.on_follow_ups ?? false,
    })),
  }
}
