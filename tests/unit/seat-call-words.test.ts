import { describe, expect, test } from "vitest"

import {
  callChoices,
  lostMoney,
  orangeChip,
  streamSeatCall,
} from "@/app/staff/follow-ups/seat-call-words"
import type { LostSeatRow } from "@/lib/services/seat-calls"

describe("Orange seats", () => {

  test("a stream's orange seat gets the same chip from its own call state (#590, C1d); a protected or paid seat gets none", () => {
    const seat = (
      kind: "occupied" | "booked",
      callState: "protected" | "not_called" | "promised" | "can_go" | null,
      promisedOn: string | null = null,
      onFollowUps = true,
    ) => {
      const call = streamSeatCall({ kind, callState, promisedOn, onFollowUps })
      return call && orangeChip(call)
    }
    expect(seat("occupied", "not_called")).toEqual({ text: "Not called", tone: "line" })
    expect(seat("occupied", "promised", "2026-12-15")).toEqual({ text: "Pays by 15 Dec", tone: "ok" })
    expect(seat("occupied", "can_go")).toEqual({ text: "No date · seat can go", tone: "wait" })
    expect(seat("occupied", "can_go", "2026-12-02")).toEqual({ text: "Missed 2 Dec · seat can go", tone: "wait" })
    expect(seat("occupied", "protected")).toBeNull()
    expect(seat("occupied", null)).toBeNull()
    expect(seat("booked", null)).toBeNull()
    // Off Orange seats (the class has room for that side): only a recorded call shows.
    expect(seat("occupied", "not_called", null, false)).toBeNull()
    expect(seat("occupied", "promised", "2026-12-15", false)).toEqual({ text: "Pays by 15 Dec", tone: "ok" })
    expect(seat("occupied", "can_go", null, false)).toEqual({ text: "No date · seat can go", tone: "wait" })
  })
})

describe("Lost seats", () => {

  test("the amount shows only to staff who see payments", () => {
    expect(lostMoney({ paid: true, totalPaid: 200_000, currentStudent: false })).toBe("Paid TZS 200,000")
    expect(lostMoney({ paid: true, totalPaid: null, currentStudent: false })).toBe("Paid")
    expect(lostMoney({ paid: false, totalPaid: null, currentStudent: true })).toBe("Current student, nothing paid")
    expect(lostMoney({ paid: false, totalPaid: 0, currentStudent: true })).toBe("Current student, nothing paid")
    expect(lostMoney({ paid: false, totalPaid: null, currentStudent: false })).toBeNull()
  })

  test("the choices follow whether money was paid and who the child is", () => {
    const labels = (lost: Pick<LostSeatRow, "paid" | "currentStudent" | "year">) => callChoices("lost", lost).map((choice) => choice.label)
    expect(labels({ paid: true, currentStudent: false, year: 2027 })).toEqual(["Will pay the whole fee", "Wants the money back"])
    expect(labels({ paid: true, currentStudent: true, year: 2027 })).toEqual(["Will pay the whole fee", "Wants the money back"])
    expect(labels({ paid: false, currentStudent: true, year: 2027 })).toEqual(["Will pay by a date", "Leaves the school"])
    expect(labels({ paid: false, currentStudent: false, year: 2027 })).toEqual(["Will pay the whole fee"])
    expect(callChoices("lost", { paid: false, currentStudent: true, year: 2027 }).map((choice) => choice.note)).toEqual([
      "When they pay, they go over the seats, up to 50.",
      "A head of school removes the student from 2027.",
    ])
  })
})
