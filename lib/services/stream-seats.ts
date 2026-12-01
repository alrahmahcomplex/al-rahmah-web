import type { SupabaseClient } from "@supabase/supabase-js"

import type { Result } from "./result"

// One stream's seats, desk by desk (#581, the seat map): who holds each seat
// and how much of the fee is paid, for staff who may view payments. Names
// come only for staff who may also view leads. This is the one read of a
// seat's kind; slice B adds current students (kind "occupied") inside the
// database function, so the screens need no change.

export type SeatKindHeld = "occupied" | "booked" | "taken"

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
}

const KINDS: ReadonlySet<string> = new Set<SeatKindHeld>(["occupied", "booked", "taken"])

export async function getStreamSeats(supabase: SupabaseClient, streamId: string): Promise<Result<StreamSeat[], StreamSeatsError>> {
  const { data, error } = await supabase.rpc("stream_seats", { stream_id: streamId })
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
    })),
  }
}
