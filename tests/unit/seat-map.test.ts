import { describe, expect, it } from "vitest"

import { paidLine } from "@/app/staff/seats/seat-map-words"
import { countSeats, deskSeats } from "@/lib/seat-map"
import type { StreamSeat } from "@/lib/services/stream-seats"

// The seat map's rules (#581): desks in booking order, counts by kind, a
// desk's name for a screen reader, the parents' message, and the pages'
// addresses. Made-up children only.

const seat = (n: number, over: Partial<StreamSeat> = {}): StreamSeat => ({
  seat: n,
  leadId: `lead-${n}`,
  admissionNumber: `ADMSN-0${n}111`,
  studentName: `CHILD NUMBER ${n}`,
  kind: "booked",
  locked: false,
  currentStudent: false,
  bookedOn: "2026-11-01",
  paid: 300_000,
  schoolFee: 2_000_000,
  over: false,
  callState: null,
  promisedOn: null,
  parent: null,
  onFollowUps: false,
  ...over,
})

describe("deskSeats", () => {
  it("puts the held seats in desk order, then the empty ones up to the stream's seats", () => {
    const desks = deskSeats([seat(2, { kind: "taken", locked: true }), seat(1), seat(3, { kind: "taken" })], 5)
    expect(desks).toEqual([
      { kind: "booked", number: "01111", locked: false },
      { kind: "taken", number: "02111", locked: true },
      { kind: "taken", number: "03111", locked: false },
      { kind: "empty" },
      { kind: "empty" },
    ])
  })

  it("never carries a name, the lead or the money: only what the Class picture may show", () => {
    const desks = deskSeats([seat(1), seat(2, { kind: "taken", locked: true })], 3)
    for (const desk of desks) for (const key of Object.keys(desk)) expect(["kind", "number", "locked"]).toContain(key)
    expect(JSON.stringify(desks)).not.toMatch(/CHILD|lead-|300000|2000000/)
  })

  it("keeps every held seat when more are held than the stream has", () => {
    expect(deskSeats([seat(1), seat(2), seat(3)], 2)).toHaveLength(3)
  })
})

describe("countSeats", () => {
  it("counts each kind, a locked seat apart from the other taken ones", () => {
    const desks = deskSeats([seat(1), seat(2, { kind: "taken" }), seat(3, { kind: "taken", locked: true }), seat(4, { kind: "occupied" })], 6)
    expect(countSeats(desks)).toEqual({ seats: 6, empty: 2, occupied: 1, booked: 1, taken: 1, locked: 1 })
  })

  it("counts the stream's seats, not the desks, when it holds children over its seats (#590)", () => {
    const desks = deskSeats([seat(1), seat(2), seat(3)], 2)
    expect(countSeats(desks, 2)).toEqual({ seats: 2, empty: 0, occupied: 0, booked: 3, taken: 0, locked: 0 })
  })
})

describe("what a desk's popover says is paid", () => {
  it("says the fee is waived for a Qualified orphan, what is paid of the fee, or that nothing is paid yet", () => {
    expect(paidLine({ paid: 0, schoolFee: 0 }, 2027)).toBe("School fee waived.")
    expect(paidLine({ paid: 800_000, schoolFee: 2_000_000 }, 2027)).toBe("Paid TZS 800,000 of TZS 2,000,000.")
    expect(paidLine({ paid: 0, schoolFee: 2_000_000 }, 2027)).toBe("Nothing paid for 2027 yet.")
  })
})
