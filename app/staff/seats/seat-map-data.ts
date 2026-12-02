import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { SeatCounts, SeatInfo } from "@/components/kit"
import { countSeats, deskSeats } from "@/lib/seat-map"
import type { LeadClass } from "@/lib/services/leads"
import { asNotFound } from "@/lib/services/no-access"
import { getStreamSeats, type StreamSeat } from "@/lib/services/stream-seats"
import { getYearStreams, type Stream } from "@/lib/services/streams"

// The class page and the stream page (#581, the seat map): a class's streams
// with their seats counted by kind, and one stream's desks. Every count comes
// from the one read of a seat's kind (getStreamSeats), so current students
// (slice B) appear here without a change.

export type StreamSeats = { stream: Stream; held: StreamSeat[]; desks: SeatInfo[]; counts: SeatCounts }

export type ClassSeats = { year: number; className: LeadClass; streams: StreamSeats[]; counts: SeatCounts }

export type SeatMapError = "forbidden" | "not_found" | "unavailable"

function addCounts(all: SeatCounts[]): SeatCounts {
  const total: SeatCounts = { seats: 0, empty: 0, occupied: 0, booked: 0, taken: 0, locked: 0 }
  for (const counts of all) for (const key of Object.keys(total) as (keyof SeatCounts)[]) total[key] += counts[key]
  return total
}

/** One stream of a class with its desks; not_found when the class has no such stream that year. */
export async function readStreamSeats(
  supabase: SupabaseClient,
  year: number,
  className: LeadClass,
  streamId: string,
): Promise<{ ok: true; data: StreamSeats } | { ok: false; error: SeatMapError }> {
  const streams = await getYearStreams(supabase, year)
  if (!streams.ok) return { ok: false, error: streams.error === "forbidden" ? "forbidden" : "unavailable" }
  const stream = streams.data.classes.find((each) => each.className === className)?.streams.find((each) => each.id === streamId)
  if (!stream) return { ok: false, error: "not_found" }
  const held = await getStreamSeats(supabase, stream.id)
  if (!held.ok) return { ok: false, error: asNotFound(held.error, "not_found") }
  const desks = deskSeats(held.data, stream.seats)
  return { ok: true, data: { stream, held: held.data, desks, counts: countSeats(desks, stream.seats) } }
}

/** A class's streams in their order, each with its desks; not_found when the class has no stream that year. */
export async function readClassSeats(
  supabase: SupabaseClient,
  year: number,
  className: LeadClass,
): Promise<{ ok: true; data: ClassSeats } | { ok: false; error: SeatMapError }> {
  const streams = await getYearStreams(supabase, year)
  if (!streams.ok) return { ok: false, error: streams.error === "forbidden" ? "forbidden" : "unavailable" }
  const entry = streams.data.classes.find((each) => each.className === className)
  if (!entry || entry.streams.length === 0) return { ok: false, error: "not_found" }
  const ordered = entry.streams.toSorted((a, b) => a.position - b.position)
  const seats = await Promise.all(ordered.map((stream) => getStreamSeats(supabase, stream.id)))
  const rows: StreamSeats[] = []
  for (const [i, read] of seats.entries()) {
    if (!read.ok) return { ok: false, error: asNotFound(read.error, "not_found") }
    const desks = deskSeats(read.data, ordered[i].seats)
    rows.push({ stream: ordered[i], held: read.data, desks, counts: countSeats(desks, ordered[i].seats) })
  }
  return { ok: true, data: { year, className, streams: rows, counts: addCounts(rows.map((row) => row.counts)) } }
}
