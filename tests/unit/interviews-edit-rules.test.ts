import { describe, expect, it } from "vitest"

import type { BoardRow } from "@/app/staff/interviews/board"
import { changedWhen, changeWarning, refusalText, savedText, shownValue } from "@/app/staff/interviews/edit-words"
import { afterEdit, askFirst, blockedWhy, cellChanges, checkCell, movesSeats, shortStaffName } from "@/app/staff/interviews/rules"
import type { CellGetter } from "@/components/kit"
import type { CellValue } from "@/lib/table-board"

// The Interviews table's edit rules and words (#799, prototype v10).

const TODAY = "2026-12-22"

const row = (change: Partial<BoardRow> = {}): BoardRow => ({
  id: "00000000-0000-4000-8000-000000000001",
  leadId: "1ead0000-0000-4000-8000-000000000001",
  serialNumber: 12,
  admissionNumber: "ADMSN-00152",
  studentName: "ASHA JUMA",
  className: "STD 3",
  dayOrBoarding: "Day",
  gender: "Girl",
  status: "Open",
  registeredOn: "2026-09-25",
  interviewedOn: null,
  result: null,
  score: null,
  feeStatus: "Not Paid",
  sentOn: null,
  readyToSend: false,
  closed: null,
  ...change,
})

// A row's values with these changes, as the table reads them.
const getter = (base: BoardRow, drafts: Record<string, CellValue> = {}): CellGetter => {
  const saved: Record<string, CellValue> = {
    result: base.result,
    score: base.score,
    interviewed: base.interviewedOn,
    fee: base.feeStatus,
    class: base.className,
  }
  return (key) => (key in drafts ? drafts[key] : (saved[key] ?? null))
}

describe("blocked cells", () => {
  it("keeps Interviewed and Score shut until a Result is picked", () => {
    const fresh = row()
    expect(blockedWhy("score", fresh, getter(fresh))).toBe("Pick a Result first. The date and score come with it.")
    expect(blockedWhy("interviewed", fresh, getter(fresh))).toBe("Pick a Result first. The date and score come with it.")
    expect(blockedWhy("score", fresh, getter(fresh, { result: "Passed" }))).toBeNull()
  })

  it("keeps a paid fee paid", () => {
    const paid = row({ feeStatus: "Paid" })
    expect(blockedWhy("fee", paid, getter(paid))).toBe("A paid fee stays paid. Correct it on the record.")
    expect(blockedWhy("fee", row(), getter(row()))).toBeNull()
  })
})

describe("a first result", () => {
  it("fills Interviewed with today, and taking it away takes the date and score back", () => {
    const fresh = row()
    expect(afterEdit(fresh, "result", "Passed", getter(fresh), TODAY)).toEqual([{ id: fresh.id, key: "interviewed", from: null, to: TODAY }])
    expect(afterEdit(fresh, "result", "Passed", getter(fresh, { interviewed: "2026-12-20" }), TODAY)).toEqual([])
    expect(afterEdit(fresh, "result", null, getter(fresh), TODAY).map((change) => change.key)).toEqual(["interviewed", "score"])
  })

  it("brings nothing on a correction", () => {
    const done = row({ result: "Failed", score: 40, interviewedOn: "2026-12-01" })
    expect(afterEdit(done, "result", "Passed", getter(done), TODAY)).toEqual([])
  })
})

describe("checks", () => {
  const fresh = row()
  it("asks for the score once a Result is drafted: 0 to 100, one decimal", () => {
    expect(checkCell(fresh, "score", getter(fresh, { result: "Passed" }), TODAY)).toBe("Add the score.")
    expect(checkCell(fresh, "score", getter(fresh, { result: "Passed", score: 101 }), TODAY)).toBe("Between 0 and 100.")
    expect(checkCell(fresh, "score", getter(fresh, { result: "Passed", score: "abc" }), TODAY)).toBe("Between 0 and 100.")
    expect(checkCell(fresh, "score", getter(fresh, { result: "Passed", score: 72.25 }), TODAY)).toBe("One decimal at most.")
    expect(checkCell(fresh, "score", getter(fresh, { result: "Passed", score: 72.5 }), TODAY)).toBeNull()
    expect(checkCell(fresh, "score", getter(fresh), TODAY)).toBeNull()
  })

  it("leaves a saved result and score as they are", () => {
    const done = row({ result: "Passed", score: 80, interviewedOn: "2026-12-01" })
    expect(checkCell(done, "score", getter(done), TODAY)).toBeNull()
  })

  it("keeps Interviewed between registration and today", () => {
    expect(checkCell(fresh, "interviewed", getter(fresh, { interviewed: "2026-12-23" }), TODAY)).toBe("The interview date can’t be later than today.")
    expect(checkCell(fresh, "interviewed", getter(fresh, { interviewed: "2026-09-24" }), TODAY)).toBe(
      "The interview date can’t be before the day the applicant was registered for interview.",
    )
    expect(checkCell(fresh, "interviewed", getter(fresh, { interviewed: "2026-09-25" }), TODAY)).toBeNull()
  })
})

describe("resetting a saved result", () => {
  const done = row({ result: "Passed", score: 80, interviewedOn: "2026-12-01" })

  it("asks first only when a saved result is taken back", () => {
    expect(askFirst("result", done, null, getter(done))?.yes).toBe("Yes, reset the result")
    expect(askFirst("result", done, "Failed", getter(done))).toBeNull()
    // Already reset, or a first result not saved yet.
    expect(askFirst("result", done, null, getter(done, { result: null }))).toBeNull()
    expect(askFirst("result", row(), null, getter(row(), { result: "Passed" }))).toBeNull()
  })

  it("empties the date and score with it, and a new pick brings the saved ones back", () => {
    expect(afterEdit(done, "result", null, getter(done, { score: 90 }), TODAY)).toEqual([
      { id: done.id, key: "interviewed", from: "2026-12-01", to: null },
      { id: done.id, key: "score", from: 80, to: null },
    ])
    const reset = { result: null, interviewed: null, score: null }
    expect(checkCell(done, "score", getter(done, reset), TODAY)).toBeNull()
    expect(checkCell(done, "interviewed", getter(done, reset), TODAY)).toBeNull()
    expect(blockedWhy("score", done, getter(done, reset))).toBe("Pick a Result first. The date and score come with it.")
    expect(afterEdit(done, "result", "Failed", getter(done, { ...reset, result: "Failed" }), TODAY)).toEqual([
      { id: done.id, key: "interviewed", from: "2026-12-01", to: "2026-12-01" },
      { id: done.id, key: "score", from: 80, to: 80 },
    ])
  })
})

describe("saving", () => {
  it("sends each changed cell by its field, leaving out refused ones", () => {
    const drafts = { class: { from: "STD 3", to: "STD 4" }, result: { from: null, to: "Passed" }, score: { from: null, to: 75 } }
    expect(cellChanges(drafts)).toEqual([
      { field: "class_name", from: "STD 3", to: "STD 4" },
      { field: "result", from: null, to: "Passed" },
      { field: "score", from: null, to: 75 },
    ])
    expect(cellChanges(drafts, new Set(["class"])).map((change) => change.field)).toEqual(["result", "score"])
  })

  it("saves seat moves one student at a time", () => {
    expect(movesSeats([{ field: "gender", from: "Boy", to: "Girl" }])).toBe(true)
    expect(movesSeats([{ field: "score", from: 1, to: 2 }])).toBe(false)
  })
})

describe("words", () => {
  it("shows values as the cells do", () => {
    expect(shownValue("score", 72.5)).toBe("72.5%")
    expect(shownValue("interviewed", null)).toBe("Not yet")
    expect(shownValue("result", null)).toBe("No result yet")
    expect(shownValue("interviewed", "2026-12-02")).toBe("2 Dec 2026")
  })

  it("says what else a change does", () => {
    const seated = { rowId: "r", fee: { from: 1_200_000, to: 1_500_000 }, assigneeCleared: "IDRISA MOHAMED", seat: { className: "STD 3" as const, label: "A", takes: "Girls" as const } }
    expect(changeWarning(row(), "class", "FORM 1", { read: seated, drafted: new Set(["class"]) })).toBe(
      "The school fee changes from TZS 1,200,000 to TZS 1,500,000. The seat in STD 3 A is given up. IDRISA MOHAMED is no longer assigned.",
    )
    expect(changeWarning(row(), "gender", "Boy", { read: seated, drafted: new Set(["gender"]) })).toBe(
      "Leaves stream STD 3 A (Girls only). The seat moves to a stream that takes boys.",
    )
    expect(changeWarning(row(), "gender", "Girl", { read: seated, drafted: new Set(["gender"]) })).toBeNull()
    expect(changeWarning(row(), "boarding", "Boarding", { read: { ...seated, assigneeCleared: null, seat: null }, drafted: new Set(["boarding"]) })).toBe(
      "The school fee changes from TZS 1,200,000 to TZS 1,500,000.",
    )
    // Without payments.view the preview gives no amounts, and no fee line shows.
    expect(changeWarning(row(), "boarding", "Boarding", { read: { rowId: "r", fee: null, assigneeCleared: null, seat: null }, drafted: new Set(["boarding"]) })).toBeNull()
    const sent = row({ result: "Passed", score: 70, interviewedOn: "2026-12-01", sentOn: "2026-12-02" })
    expect(changeWarning(sent, "score", 75, { read: undefined, drafted: new Set(["score"]) })).toBe(
      "The result was sent on 2 Dec 2026. It shows as not sent until you send it again.",
    )
  })

  it("says who changed a refused cell, and when", () => {
    const at = "2026-12-22T07:42:00Z" // 10:42 in Tanzania
    const stale = { field: "class_name" as const, outcome: "refused" as const, code: "stale" as const, now: "STD 3", changedBy: { staffName: "Asha Mohamed Ali", changedAt: at } }
    expect(refusalText(stale, [stale], TODAY)).toBe("ASHA A. changed this at 10:42. It now says STD 3.")
    expect(refusalText({ ...stale, changedBy: { staffName: null, changedAt: at } }, [], TODAY)).toBe("This changed at 10:42. It now says STD 3.")
    expect(changedWhen("2026-12-21T07:42:00Z", TODAY)).toBe("on 21 Dec at 10:42")
    expect(shortStaffName("asha")).toBe("ASHA")
  })

  it("names the partner a refused group waits on", () => {
    const score = { field: "score" as const, outcome: "refused" as const, code: "invalid" as const, reason: "score_out_of_range" }
    const result = { field: "result" as const, outcome: "refused" as const, code: "partner_refused" as const }
    expect(refusalText(score, [score, result])).toBe("Enter a score from 0 to 100.")
    expect(refusalText(result, [score, result])).toBe("Not saved. It saves together with Score.")
  })

  it("counts the save in the toast", () => {
    expect(savedText({ saved: 3, refused: 0, left: 0 })).toBe("3 changes saved.")
    expect(savedText({ saved: 2, refused: 1, left: 0 })).toBe("2 changes saved. 1 refused.")
    expect(savedText({ saved: 1, refused: 0, left: 4 })).toBe("1 change saved. 4 left to save.")
  })
})
