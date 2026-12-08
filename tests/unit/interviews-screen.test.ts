import { describe, expect, it } from "vitest"

import {
  defaultInterviewYear,
  EMPTY_BOARD,
  matchesSearch,
  passes,
  searchTerms,
  type BoardRow,
  type BoardState,
} from "@/app/staff/interviews/board"
import { interviewsBackHref } from "@/app/staff/interviews/record-link"
import { navFor, STAFF_NAV } from "@/app/staff/navigation"

// The Interviews list's rules (prototype 1MpUKuX27V6pc1CS1z1URz v5): the
// search, the filters, the sort, the pages and the address.

let next = 0
function row(overrides: Partial<BoardRow>): BoardRow {
  next += 1
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`,
    leadId: `00000000-0000-4000-9000-${String(next).padStart(12, "0")}`,
    serialNumber: next,
    admissionNumber: `ADMSN-${String(100 + next).padStart(5, "0")}`,
    studentName: "Sample Pupil",
    className: "STD 1",
    dayOrBoarding: "Day",
    registeredOn: "2026-11-01",
    result: null,
    score: null,
    feeStatus: "Paid",
    sentOn: null,
    readyToSend: false,
    closed: null,
    ...overrides,
  }
}

const state = (changes: Partial<BoardState>): BoardState => ({ ...EMPTY_BOARD, ...changes })

describe("the search", () => {
  const amina = row({ studentName: "Amina Juma Mrisho", admissionNumber: "ADMSN-00142", serialNumber: 7 })

  it("matches the start of any part of the name, in any order and any case", () => {
    expect(matchesSearch(amina, searchTerms("ami"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("JUMA"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("mri amina"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("  "))).toBe(true)
  })

  it("finds the Admission Number by its digits, with or without the leading zeros, and the S/N", () => {
    expect(matchesSearch(amina, searchTerms("142"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("00142"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("admsn-00142"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("7"))).toBe(true)
    expect(matchesSearch(amina, searchTerms("42"))).toBe(false)
  })
})

describe("the filters", () => {
  const rows = [
    row({ className: "KG 1", registeredOn: "2026-11-10", result: "Passed", score: 80, feeStatus: "Paid", sentOn: "2026-11-12" }),
    row({ className: "KG 2", registeredOn: "2026-11-10", result: null, feeStatus: "Not Paid" }),
    row({ className: "STD 3", registeredOn: "2026-11-11", result: "Failed", score: 30, feeStatus: "Paid" }),
  ]
  const kept = (s: BoardState) => rows.filter((r) => passes(r, s, searchTerms(s.q))).map((r) => r.className)

  it("keeps the day registered, the result, the fee and whether the result was sent", () => {
    expect(kept(state({ date: "2026-11-10" }))).toEqual(["KG 1", "KG 2"])
    expect(kept(state({ result: ["none"] }))).toEqual(["KG 2"])
    expect(kept(state({ result: ["Failed"] }))).toEqual(["STD 3"])
    expect(kept(state({ fee: "Not Paid" }))).toEqual(["KG 2"])
    expect(kept(state({ sent: "sent" }))).toEqual(["KG 1"])
    expect(kept(state({ sent: "not-sent" }))).toEqual(["KG 2", "STD 3"])
  })
})

describe("View full record and back", () => {

  it("leads back to the same list, without its open sheet, and nowhere else", () => {
    expect(interviewsBackHref("year=2027&q=ami&open=00000000-0000-4000-8000-000000000001")).toBe("/staff/interviews?year=2027&q=ami")
    expect(interviewsBackHref("interviews")).toBe("/staff/interviews")
    expect(interviewsBackHref("year=2027&next=https://example.com")).toBe("/staff/interviews?year=2027")
    expect(interviewsBackHref(undefined)).toBeNull()
  })
})

describe("defaultInterviewYear", () => {
  it("opens on the current year when it has registrations", () => {
    expect(defaultInterviewYear([2026, 2027], 2027)).toBe(2027)
  })

  it("otherwise opens on the next year that has registrations", () => {
    expect(defaultInterviewYear([2025, 2028, 2029], 2027)).toBe(2028)
  })

  it("otherwise opens on the latest year, and on the current year with none at all", () => {
    expect(defaultInterviewYear([2024, 2025], 2027)).toBe(2025)
    expect(defaultInterviewYear([], 2027)).toBe(2027)
  })
})

describe("the Interviews navigation entry", () => {
  it("shows Interviews to anyone who may view leads, and to no one else", () => {
    const interviews = STAFF_NAV.find((entry) => entry.label === "Interviews")
    expect(interviews).toMatchObject({ href: "/staff/interviews", label: "Interviews", group: "Admissions", permission: "leads.view" })
    expect(navFor(["leads.view"])).toContain(interviews)
    expect(navFor(["payments.view", "interview_payments.record"])).not.toContain(interviews)
  })
})
