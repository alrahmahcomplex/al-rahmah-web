import { describe, expect, it } from "vitest"

import { paidLine } from "@/app/staff/seats/seat-map-words"
import { classFromSlug, classHref, classSlug, shortStreamName, streamHref } from "@/app/staff/seats/seat-map-routes"
import { classMessage, countSeats, deskLabel, deskSeats, seatDigits } from "@/lib/seat-map"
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

describe("a desk's name for a screen reader", () => {
  it("says the kind, whether it is fully paid, and the number", () => {
    expect(deskLabel({ kind: "empty" })).toBe("Empty seat")
    expect(deskLabel({ kind: "booked", number: "28306" })).toBe("Booked, Admission Number 28306")
    expect(deskLabel({ kind: "taken", number: "77140", locked: true })).toBe("Taken, fully paid, Admission Number 77140")
  })

  it("reads an Admission Number as its digits", () => {
    expect(seatDigits("ADMSN-00312")).toBe("00312")
  })
})

describe("classMessage", () => {
  const counts = { seats: 40, empty: 7, occupied: 6, booked: 9, taken: 9, locked: 9 }

  it("thanks the parents who paid, says how many seats are empty, and names the year", () => {
    const en = classMessage({ title: "FORM 1 C (Boys)", year: 2027, counts }, "en")
    expect(en).toMatch(/^Dear parents, here are the seats of FORM 1 C \(Boys\) for 2027 at Al-Rahmah Schools\./)
    expect(en).toContain("Congratulations to the 27 parents who have already paid the school fee.")
    expect(en).toContain("Only 7 seats are still empty")
    const sw = classMessage({ title: "FORM 1 C (Boys)", year: 2027, counts }, "sw")
    expect(sw).toContain("Hongera kwa wazazi 27 ambao wameshalipa ada ya shule.")
    expect(sw).toContain("Zimebaki nafasi 7 tu")
  })

  it("says the class is full when no seat is empty", () => {
    const full = { ...counts, empty: 0 }
    expect(classMessage({ title: "KG 2 A", year: 2027, counts: full }, "en")).toContain("This class is now full.")
    expect(classMessage({ title: "KG 2 A", year: 2027, counts: full }, "sw")).toContain("Darasa hili limejaa.")
  })
})

describe("the seat map's addresses", () => {
  it("turns a class into a slug and back", () => {
    expect(classSlug("DAY CARE")).toBe("day-care")
    expect(classFromSlug("form-1")).toBe("FORM 1")
    expect(classFromSlug("form-9")).toBeNull()
    expect(classHref(2027, "KG 2")).toBe("/staff/seats/2027/kg-2")
    expect(streamHref(2027, "KG 2", "abc")).toBe("/staff/seats/2027/kg-2/abc")
  })

  it("names a stream without who it takes, or the class alone without a label", () => {
    expect(shortStreamName("FORM 1", "C")).toBe("FORM 1 C")
    expect(shortStreamName("STD 1", "")).toBe("STD 1")
  })
})

describe("what a desk's popover says is paid", () => {
  it("says the fee is waived for a Qualified orphan, what is paid of the fee, or that nothing is paid yet", () => {
    expect(paidLine({ paid: 0, schoolFee: 0 }, 2027)).toBe("School fee waived.")
    expect(paidLine({ paid: 800_000, schoolFee: 2_000_000 }, 2027)).toBe("Paid TZS 800,000 of TZS 2,000,000.")
    expect(paidLine({ paid: 0, schoolFee: 2_000_000 }, 2027)).toBe("Nothing paid for 2027 yet.")
  })
})
