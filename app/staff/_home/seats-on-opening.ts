import type { SupabaseClient } from "@supabase/supabase-js"

import { getSeatFiguresByClass, getSeatsByClass, type ClassStreamFigures, type SeatsByClass } from "@/lib/services/dashboard"
import type { Result } from "@/lib/services/result"

/**
 * The seats in the year the Seats screen opens on, so what the Seats
 * shortcut says about a full class matches the page its link opens,
 * whichever year Home's charts show.
 */
export function seatsOnOpening(supabase: SupabaseClient, today: string) {
  return getSeatsByClass(supabase, null, today)
}

/**
 * What the Seats tab draws for `year` (#605): the opening year's figures
 * when that is the year, else a read of its own. Null when `year` has no Fee
 * schedule, where the service would answer with another year's seats.
 */
export async function seatsToDraw(
  supabase: SupabaseClient,
  opening: SeatsByClass,
  year: number,
  today: string,
): Promise<Result<ClassStreamFigures[] | null, "forbidden" | "unavailable">> {
  if (opening.year === year) return { ok: true, data: opening.figures }
  if (!opening.years.includes(year)) return { ok: true, data: null }
  const read = await getSeatFiguresByClass(supabase, year, today)
  if (!read.ok) return read
  return { ok: true, data: read.data.year === year ? read.data.classes : null }
}
