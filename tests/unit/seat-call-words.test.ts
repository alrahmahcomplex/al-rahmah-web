import { describe, expect, test } from "vitest"

import {
  callChoices,
  dayMonth,
  lostCaption,
  lostChip,
  lostMoney,
  orangeCaption,
  orangeChip,
  parentText,
  streamSeatCall,
  waitingText,
} from "@/app/staff/follow-ups/seat-call-words"
import type { LostSeatRow, SeatCall } from "@/lib/services/seat-calls"

// The words of Follow-ups' calls about seats (#590, prototype Seat Map
// Build 2 v3). Every name is made up.

function call<O extends SeatCall["outcome"]>(outcome: O, promisedOn: string | null = null): SeatCall<O> {
  return { id: "c1", outcome, promisedOn, note: null, calledAt: "2026-12-02T08:00:00Z", calledByName: "TEST ADMISSIONS" }
}

const LOST: LostSeatRow = {
  leadId: "l1",
  admissionNumber: "ADMSN-62215",
  studentName: "RAJABU SAIDI KOMBO",
  year: 2027,
  className: "FORM 1",
  stream: { id: "s1", label: "C", takes: "Boys" },
  parent: { name: "SAIDI HEMEDI KOMBO", phone: "+255745990213" },
  lostSeatId: "x1",
  currentStudent: false,
  // 2 Dec, 08:00 in Tanzania
  lostAt: "2026-12-02T05:00:00Z",
  paid: true,
  totalPaid: 200_000,
  call: null,
}

describe("Orange seats", () => {
  test("the chip follows the state and the latest call", () => {
    expect(orangeChip({ state: "not_called", call: null })).toEqual({ text: "Not called", tone: "line" })
    expect(orangeChip({ state: "promised", call: call("pays_by_date", "2026-12-15") })).toEqual({ text: "Pays by 15 Dec", tone: "ok" })
    expect(orangeChip({ state: "can_go", call: call("no_date") })).toEqual({ text: "No date · seat can go", tone: "wait" })
    expect(orangeChip({ state: "can_go", call: call("pays_by_date", "2026-12-02") })).toEqual({ text: "Missed 2 Dec · seat can go", tone: "wait" })
  })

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

  test("the caption names the first instalment's due date", () => {
    expect(orangeCaption([{ firstDue: "2026-11-30" }, { firstDue: "2026-11-30" }])).toBe(
      "Current students who did not pay by 30 Nov 2026, in a class with no empty seat.",
    )
  })

  test("the choices are a date or no date", () => {
    expect(callChoices("orange").map((choice) => [choice.label, choice.dated, choice.note])).toEqual([
      ["Will pay by a date", true, "The seat stays until that day."],
      ["Gave no date", false, "The seat can go to a family who pays."],
    ])
  })
})

describe("Lost seats", () => {
  test("the chip says what the parent said", () => {
    expect(lostChip({ call: null }).text).toBe("Not called")
    expect(lostChip({ call: call("whole_fee_by_date", "2026-12-10") }).text).toBe("Pays the whole fee by 10 Dec")
    expect(lostChip({ call: call("pays_by_date", "2026-12-12") }).text).toBe("Pays by 12 Dec")
    expect(lostChip({ call: call("refund") }).text).toBe("Wants the money back")
    expect(lostChip({ call: call("leaves") }).text).toBe("Leaves the school")
  })

  test("the caption gives the stream, the day, what was paid and the parent", () => {
    expect(lostCaption(LOST)).toBe("FORM 1 C (Boys) · Lost 2 Dec · Paid TZS 200,000 · SAIDI HEMEDI KOMBO, +255 745 990 213")
  })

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

test("the page's subtitle counts the calls waiting", () => {
  expect(waitingText(1)).toBe("1 call about a seat is waiting.")
  expect(waitingText(3)).toBe("3 calls about seats are waiting.")
})

test("a parent's name is in capitals, and a child with no parent on file says so", () => {
  expect(parentText(null)).toBe("No parent on file")
  expect(parentText({ name: "Amina Saidi Mrisho", phone: "+255712555014" })).toBe("AMINA SAIDI MRISHO, +255 712 555 014")
  expect(dayMonth("2027-01-05")).toBe("5 Jan")
})
