import { describe, expect, it } from "vitest"

import { paymentBlocked, SEAT_CLAIM_SCREENS, seatMoveRefused } from "@/lib/seat-claim-gate"

// Until C2 draws Record payment's four cases (#590), Record payment works as
// before Build 2: a child with no empty seat is blocked, and a payment that
// would move a seat is refused at review, unless the child already waits.

describe("before C2", () => {
  it("is switched off", () => {
    expect(SEAT_CLAIM_SCREENS).toBe(false)
  })

  it("blocks a child with no empty seat, though a payment could go over the seats", () => {
    expect(paymentBlocked({ blocked: false, noEmptySeat: true })).toBe(true)
    expect(paymentBlocked({ blocked: false, noEmptySeat: false })).toBe(false)
  })

  it("refuses a payment that would take an orange seat, go over the seats or take a seat with the whole fee", () => {
    for (const move of ["orange", "over", "whole_fee"] as const) {
      expect(seatMoveRefused({ case: move, heldSeat: false })).toBe(true)
      // A child already waiting goes on waiting: their payment is kept.
      expect(seatMoveRefused({ case: move, heldSeat: true })).toBe(false)
    }
    for (const stays of ["none", "empty", "waits"] as const) expect(seatMoveRefused({ case: stays, heldSeat: false })).toBe(false)
  })
})
