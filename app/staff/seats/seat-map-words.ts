import type { SeatCounts, SeatTile, StreamTableWords } from "@/components/kit"

// The words of the class page and the stream page (#581, prototype "Class
// Seat Map" v23).

/** The kinds of seat with their counts, for a stream or a whole class. */
export function seatTiles(counts: SeatCounts, year: number): SeatTile[] {
  return [
    { kind: "empty", name: "Empty", caption: "Nobody holds it.", count: counts.empty },
    { kind: "occupied", name: "Occupied", caption: `A current student moving up who has not paid for ${year} yet.`, count: counts.occupied },
    { kind: "booked", name: "Booked", caption: "A deposit is paid, below the first instalment.", count: counts.booked },
    { kind: "taken", name: "Taken", caption: "The first instalment or more is paid.", count: counts.taken },
    { kind: "taken", locked: true, name: "Taken and locked", caption: "The whole school fee is paid.", count: counts.locked },
  ]
}

export const STREAM_TABLE_WORDS: StreamTableWords = {
  stream: "Stream",
  headings: { seats: "Seats", empty: "Empty", occupied: "Occupied", booked: "Booked", taken: "Taken", locked: "Locked" },
  units: { seats: "seats", empty: "empty", occupied: "occupied", booked: "booked", taken: "taken", locked: "locked" },
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const tzs = (amount: number) => `TZS ${amount.toLocaleString("en-US")}`

/** What is paid towards the school fee; a Qualified orphan's waived fee is 0 and holds a locked seat. */
export function paidLine(detail: { paid: number; schoolFee: number | null }, year: number): string {
  if (detail.schoolFee === 0) return "School fee waived."
  if (detail.paid > 0 && detail.schoolFee) return `Paid ${tzs(detail.paid)} of ${tzs(detail.schoolFee)}.`
  return `Nothing paid for ${year} yet.`
}
