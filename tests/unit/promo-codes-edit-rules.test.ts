import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }))
vi.mock("@/app/staff/promo-codes/actions", () => ({}))
vi.mock("@/app/staff/promo-codes/edit-actions", () => ({}))
vi.mock("@/app/staff/promo-codes/file-actions", () => ({}))

import type { PromoRow } from "@/app/staff/promo-codes/board"
import { blockedWhy, changeNote, changesOf, checkCell, parseName, parseNote, tableAnswers } from "@/app/staff/promo-codes/cells"
import { tableColumns } from "@/app/staff/promo-codes/promo-codes"
import type { CellValue } from "@/lib/table-board"

// The Promo codes table's edit rules and words (#823).

const TODAY = "2026-12-29"
const row = (change: Partial<PromoRow> = {}): PromoRow => ({
  id: "c0000000-0000-4000-8000-000000000001",
  code: "INSTA26",
  name: "Instagram advert",
  note: null,
  amount: 10_000,
  endsOn: null,
  state: "active",
  effectiveState: "active",
  studentCount: 0,
  unpaidCount: 0,
  createdAt: "2026-12-01T08:00:00Z",
  updatedAt: "2026-12-01T08:00:00Z",
  place: 0,
  ...change,
})

describe("what is typed", () => {
  it("keeps a name's and a note's own case, and an empty note is none", () => {
    expect([parseName("  Open   day "), parseNote(" Posted in June "), parseNote("  ")]).toEqual(["Open day", "Posted in June", null])
  })

  it.each<[string, CellValue, string | null]>([
    ["name", "Open day", null],
    ["name", null, "Give the code a name staff will recognise."],
    ["name", "x".repeat(81), "Give the code a name staff will recognise. Up to 80 characters."],
    ["note", null, null],
    ["note", "x".repeat(201), "Keep the note to 200 characters."],
    ["discount", 0, null],
    ["discount", 50_000, null],
    ["discount", 50_001, "Whole shillings between 0 and 50,000."],
    ["discount", null, "Whole shillings between 0 and 50,000."],
    ["last_day", TODAY, null],
    ["last_day", "2026-12-28", "Today or later."],
  ])("%s %j: %j", (key, value, why) => expect(checkCell(row(), key, () => value, TODAY)).toBe(why))

  it("leaves an Expired code's own last day alone", () => expect(checkCell(row({ endsOn: "2026-11-30" }), "last_day", () => "2026-11-30", TODAY)).toBeNull())
})

describe("who may change what", () => {
  const editable = (canManage: boolean) =>
    tableColumns({ terms: [], changing: null, today: TODAY, canManage })
      .filter((column) => column.editable)
      .map((column) => column.key)

  it("offers four columns to staff who set discounts, and none to anyone else", () => {
    expect(editable(true)).toEqual(["name", "note", "discount", "last_day"])
    expect(editable(false)).toEqual([])
  })

  it("locks an Ended code whole, and no Paused or Expired one", () => {
    expect(blockedWhy(row({ state: "ended", effectiveState: "ended" }))).toBe("This Promo code has ended, so nothing about it can change.")
    expect([blockedWhy(row({ state: "paused", effectiveState: "paused" })), blockedWhy(row({ effectiveState: "expired" }))]).toEqual([null, null])
  })
})

describe("the Save check", () => {
  const note = (keys: string[], key: string, count: number | null = 3) =>
    changeNote(row(), key, Object.fromEntries(keys.map((each) => [each, { from: null, to: "x" }])), new Map(count === null ? [] : [[row().id, count]]))
  const warn = "3 unpaid interview fees will change."

  it("asks a reason for a discount or a last day, never for a name or a note", () => {
    expect([note(["name"], "name"), note(["note"], "note")]).toEqual([{}, {}])
    expect([note(["discount"], "discount", 0), note(["last_day"], "last_day", 0)]).toEqual([{ needsReason: true }, { needsReason: true }])
  })

  it("says when the fees could not be read, never that none change", () => {
    const lost = "The families could not be listed just now. Try again in a moment."
    expect([note(["discount"], "discount", null), note(["last_day"], "last_day", null)]).toEqual([{ needsReason: true, warn: lost }, { needsReason: true, warn: lost }])
  })

  it("counts the fees a code's changes move, once when it changes both", () => {
    expect([note(["discount"], "discount"), note(["last_day"], "last_day")]).toEqual([{ needsReason: true, warn }, { needsReason: true, warn }])
    expect([note(["discount", "last_day"], "discount"), note(["discount", "last_day"], "last_day")]).toEqual([{ needsReason: true, warn }, { needsReason: true }])
  })
})

describe("the save", () => {
  it("sends each change under the database's own field", () => {
    expect(changesOf({ name: { from: "A", to: "B" }, discount: { from: 10_000, to: 0 }, last_day: { from: null, to: "2027-01-31" } })).toEqual([
      { field: "name", from: "A", to: "B" },
      { field: "amount", from: 10_000, to: 0 },
      { field: "ends_on", from: null, to: "2027-01-31" },
    ])
  })

  it("says a last day the save refused must be today or later", () => {
    const refused = tableAnswers([{ promoId: "1", status: "done", cells: [{ field: "ends_on", outcome: "refused", code: "promo", error: "invalid-ends-on" }] }])
    expect(refused).toEqual([{ id: "1", status: "done", cells: { last_day: { why: "Today or later." } } }])
  })

  it("puts each answer on its cell, in the sheet's words", () => {
    const id = row().id
    expect(
      tableAnswers([
        {
          promoId: id,
          status: "done",
          cells: [
            { field: "name", outcome: "saved" },
            { field: "note", outcome: "refused", code: "failed" },
            { field: "amount", outcome: "refused", code: "promo", error: "invalid-reason" },
            { field: "ends_on", outcome: "refused", code: "stale", now: null, changedBy: null },
          ],
        },
        { promoId: "2", status: "refused", reason: "not_found" },
        { promoId: "3", status: "refused", reason: "forbidden" },
        { promoId: "4", status: "not_tried" },
      ]),
    ).toEqual([
      {
        id,
        status: "done",
        cells: {
          name: "saved",
          note: "left",
          discount: { why: "A reason is required, up to 500 characters." },
          last_day: { why: "Someone else changed this. It now says No end date." },
        },
      },
      { id: "2", status: "gone", say: "This Promo code could not be found. Reload the page and try again." },
      { id: "3", status: "refused", why: "Your role can't change Promo codes." },
      { id: "4", status: "not_tried" },
    ])
  })
})
