import { describe, expect, test } from "vitest"

import {
  atFiftyNote,
  belowDepositNote,
  overLine,
  seatMoveNote,
  type SeatChild,
} from "@/app/staff/applicants/[id]/seat-text"

// Who keeps a seat (#590, prototype "Seat Map Build 2" v3, Record a payment,
// and the lead's word answers of 2026-12-01).
describe("a payment that moves a seat", () => {
  const HASSANI: SeatChild = { studentName: "Hassani Juma Kiwelu", gender: "Boy", className: "FORM 1" }
  const stream = { id: "s", className: "FORM 1" as const, label: "C", takes: "Boys" as const, seats: 40 }
  const loser = {
    leadId: "l",
    admissionNumber: "ADMSN-62215",
    studentName: "Rajabu Saidi Kombo",
    totalPaid: 200_000,
    schoolFee: 2_200_000,
    call: null,
    callOn: null,
  }

  test("over the seats names the stream with the fewest students", () => {
    expect(seatMoveNote(HASSANI, { case: "over", stream, overBy: 1, loser: null })).toBe(
      "No empty seat for boys in FORM 1, and no orange seat can go. HASSANI goes over the seats of FORM 1 C (Boys), the stream with the fewest students.",
    )
    expect(overLine(stream, 1)).toBe("41 of 40 seats · a stream holds up to 50")
    const noAnswer: SeatChild = { ...HASSANI, gender: null }
    expect(seatMoveNote(noAnswer, { case: "over", stream: { ...stream, takes: "Mixed" }, overBy: 1, loser: null })).toMatch(/^No empty seat in FORM 1, /)
  })

  test("the whole fee shows what the child who paid least paid of their fee, when the money may be shown", () => {
    expect(seatMoveNote(HASSANI, { case: "whole_fee", stream, overBy: 0, loser })).toBe(
      "Every FORM 1 stream for boys has 50 students. This payment of the whole fee takes the seat of RAJABU SAIDI KOMBO, who paid least: TZS 200,000 of TZS 2,200,000.",
    )
    expect(seatMoveNote(HASSANI, { case: "whole_fee", stream, overBy: 0, loser: { ...loser, totalPaid: null, schoolFee: null } })).toMatch(
      /takes the seat of RAJABU SAIDI KOMBO, who paid least\.$/,
    )
  })

  test("refusals: at 50 only the whole fee, below the deposit only the deposit", () => {
    expect(atFiftyNote(HASSANI, 2_200_000)).toBe("Every FORM 1 stream for boys has 50 students. Only the whole fee, TZS 2,200,000, can take a seat now.")
    expect(belowDepositNote(HASSANI, { booksAt: 300_000, booksKind: "deposit" })).toBe(
      "No empty seat for boys in FORM 1. Only the deposit, TZS 300,000, or more can take a seat now.",
    )
  })
})
