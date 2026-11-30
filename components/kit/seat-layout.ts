// Where the desks of a classroom stand (#581, prototype "Class Seat Map"
// v23). Five rows. The columns stand in groups with a walkway between them:
// 35 seats are 7 columns as 2 | 3 | 2, 40 are four groups of 2, 45 are
// 3 | 3 | 3. Any other size has seats / 5 columns, rounded up, in groups of
// 2 or 3, and its last row filled from the left (lead's call).

export type SeatLayout = {
  /** Desks in one row. */
  cols: number
  /** How many columns each group holds, from the left. */
  groups: readonly number[]
  rows: number
}

const GROUPS: Record<number, readonly number[]> = {
  1: [1],
  2: [2],
  3: [3],
  4: [2, 2],
  5: [2, 3],
  6: [2, 2, 2],
  7: [2, 3, 2],
  8: [2, 2, 2, 2],
  9: [3, 3, 3],
  10: [2, 3, 3, 2],
}

/** A whole number of seats, 0 or more; anything else counts as 0. */
export function seatCount(seats: number): number {
  return Number.isFinite(seats) ? Math.max(0, Math.floor(seats)) : 0
}

export function seatLayout(seats: number): SeatLayout {
  const count = seatCount(seats)
  const cols = Math.max(1, Math.ceil(count / 5))
  let groups = GROUPS[cols]
  if (!groups) {
    const made: number[] = []
    for (let left = cols; left > 0; ) {
      const take = left === 3 ? 3 : Math.min(2, left)
      made.push(take)
      left -= take
    }
    groups = made
  }
  return { cols, groups, rows: Math.ceil(count / cols) }
}
