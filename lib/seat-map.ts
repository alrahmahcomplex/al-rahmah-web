import type { SeatCounts, SeatInfo } from "@/components/kit"
import type { Language } from "@/lib/languages"
import type { StreamSeat } from "@/lib/services/stream-seats"

// The seat map's rules and words (#581, prototype "Class Seat Map" v23):
// a stream's desks, its counts by kind, a desk's name for a screen reader,
// and the ready message parents get with the Class picture. Pure.

/** The digits of an Admission Number, as a desk shows it: ADMSN-00312 is 00312. */
export function seatDigits(admissionNumber: string): string {
  return admissionNumber.replace(/\D/g, "")
}

/**
 * The stream's desks in desk order: every held seat, then the empty ones up
 * to the stream's seats. Only the kind, the digits and the padlock: never a
 * name, so the result can go into the Class picture.
 */
export function deskSeats(held: readonly StreamSeat[], seats: number): SeatInfo[] {
  const desks: SeatInfo[] = held
    .toSorted((a, b) => a.seat - b.seat)
    .map((seat) => ({ kind: seat.kind, number: seatDigits(seat.admissionNumber), locked: seat.locked }))
  while (desks.length < seats) desks.push({ kind: "empty" })
  return desks
}

/**
 * How many seats of each kind; `taken` leaves out the locked ones. `seats` is
 * the stream's seats: a stream holding children over its seats (#590) draws a
 * desk for each of them, but has no more seats for it.
 */
export function countSeats(desks: readonly SeatInfo[], seats: number = desks.length): SeatCounts {
  const counts: SeatCounts = { seats: Math.min(seats, desks.length), empty: 0, occupied: 0, booked: 0, taken: 0, locked: 0 }
  for (const desk of desks) {
    if (desk.kind === "taken" && desk.locked) counts.locked++
    else counts[desk.kind]++
  }
  return counts
}

const KIND_WORD = { occupied: "Occupied", booked: "Booked", taken: "Taken" } as const

/** What a screen reader hears for a desk. */
export function deskLabel(desk: SeatInfo): string {
  if (desk.kind === "empty") return "Empty seat"
  return `${KIND_WORD[desk.kind]}${desk.locked ? ", fully paid" : ""}${desk.number ? `, Admission Number ${desk.number}` : ""}`
}

export type ClassMessageFacts = {
  /** The stream's name, such as "FORM 1 C (Boys)". */
  title: string
  year: number
  counts: SeatCounts
}

/** The ready message that goes with the Class picture, in English or Kiswahili. */
export function classMessage({ title, year, counts }: ClassMessageFacts, language: Language): string {
  const paid = counts.booked + counts.taken + counts.locked
  if (language === "sw") {
    return (
      `Ndugu wazazi, hizi ni nafasi za darasa la ${title} kwa mwaka ${year} katika Shule za Al-Rahmah.\n\n` +
      `Hongera kwa wazazi ${paid} ambao wameshalipa ada ya shule. Nafasi za watoto wenu zimehifadhiwa, na zile zenye kufuli zimelipiwa ada yote.\n\n` +
      (counts.empty > 0 ? `Zimebaki nafasi ${counts.empty} tu na zinajaa haraka. ` : "Darasa hili limejaa. ") +
      "Kama bado hujalipa, tafadhali lipa ada ya shule mapema ili mtoto wako asikose nafasi ya kusoma katika Shule za Al-Rahmah.\n\n" +
      "Tafadhali zingatia: ni nafasi yenye kufuli tu ndiyo iliyo salama. Darasa likijaa, mzazi anayelipa ada yote anaweza kuchukua nafasi ambayo haijalipiwa yote."
    )
  }
  return (
    `Dear parents, here are the seats of ${title} for ${year} at Al-Rahmah Schools.\n\n` +
    `Congratulations to the ${paid} parents who have already paid the school fee. Your children’s seats are held, and the seats with a padlock are fully paid.\n\n` +
    (counts.empty > 0 ? `Only ${counts.empty} seats are still empty and they are filling up fast. ` : "This class is now full. ") +
    "If you have not paid yet, please pay the school fee promptly so that your child does not miss a seat at Al-Rahmah Schools.\n\n" +
    "Please note: only a seat with a padlock is safe. When a class is full, a parent who pays the full fee can take a seat that is not fully paid."
  )
}
