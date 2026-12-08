import { describe, expect, it } from "vitest"

import {
  agentRecordHref,
  EMPTY_STUDENTS,
  narrowed,
  orderValues,
  parseStudents,
  parseStudentsYear,
  passes,
  RECORD_STEPS,
  sortStudents,
  type StudentRow,
  type StudentsState,
} from "@/app/staff/agents/[id]/students-board"
import { pageBefore } from "@/components/kit/use-came-from-app"
import { searchTerms } from "@/lib/list-board"

// The Students table on an agent's record page (#670, spec #666 decision 20):
// search, filters, sort and the address.

const AGENT = "a0a0a0a0-0000-4000-8000-000000000670"

function student(overrides: Partial<StudentRow> = {}): StudentRow {
  return {
    id: "1ead0000-0000-4000-8000-000000000001",
    admissionNumber: "ADMSN-00101",
    studentName: "AMINA JUMA SALIM",
    className: "STD 4",
    status: "Applied",
    closed: false,
    createdAt: "2026-07-01T08:00:00Z",
    appliedOn: "2026-07-01",
    custodian: null,
    feePaid: false,
    amountOff: 0,
    ...overrides,
  }
}

const state = (overrides: Partial<StudentsState> = {}): StudentsState => ({ ...EMPTY_STUDENTS, ...overrides })

describe("passes", () => {
  it("matches the search on the name or the Admission Number", () => {
    const row = student()
    expect(passes(row, state(), searchTerms("amina"))).toBe(true)
    expect(passes(row, state(), searchTerms("00101"))).toBe(true)
    expect(passes(row, state(), searchTerms("zuberi"))).toBe(false)
  })

  it("applies every value filter and the applied day, leaving out the one asked", () => {
    const row = student({ feePaid: true })
    const picked = state({ fee: { keep: true, values: ["Not paid"] }, class: { keep: true, values: ["STD 4"] } })
    expect(passes(row, picked, [])).toBe(false)
    expect(passes(row, picked, [], "fee")).toBe(true)
    expect(passes(row, state({ applied: "2026-07-02" }), [])).toBe(false)
    expect(passes(row, state({ applied: "2026-07-01" }), [])).toBe(true)
    expect(passes(row, state({ status: { keep: false, values: ["Applied"] } }), [])).toBe(false)
  })
})

describe("orderValues", () => {
  it("orders classes and fees as the school does and names from A", () => {
    expect(orderValues("class", ["FORM 1", "KG 1", "STD 4"])).toEqual(["KG 1", "STD 4", "FORM 1"])
    expect(orderValues("fee", ["Not paid", "Paid"])).toEqual(["Paid", "Not paid"])
    expect(orderValues("name", ["ZUBERI", "AMINA", "AMINA"])).toEqual(["AMINA", "ZUBERI"])
  })
})

describe("sortStudents", () => {
  const older = student({ id: "1ead0000-0000-4000-8000-000000000002", studentName: "ZUBERI ALI", createdAt: "2026-06-01T08:00:00Z", className: "FORM 1" })
  const newer = student({ id: "1ead0000-0000-4000-8000-000000000003", studentName: "BAKARI ALI", createdAt: "2026-08-01T08:00:00Z", className: "KG 2" })

  it("puts the newest application first by default", () => {
    expect(sortStudents([older, newer], null).map((r) => r.id)).toEqual([newer.id, older.id])
  })

  it("sorts by name and by class in the school's order", () => {
    expect(sortStudents([older, newer], { key: "name", dir: "asc" }).map((r) => r.studentName)).toEqual(["BAKARI ALI", "ZUBERI ALI"])
    expect(sortStudents([newer, older], { key: "class", dir: "desc" }).map((r) => r.className)).toEqual(["FORM 1", "KG 2"])
  })
})

describe("narrowed", () => {
  it("is true only when a search or a filter is set", () => {
    expect(narrowed(state())).toBe(false)
    expect(narrowed(state({ q: "  " }))).toBe(false)
    expect(narrowed(state({ fee: { keep: true, values: ["Paid"] } }))).toBe(true)
  })
})

describe("the address", () => {
  it("leaves defaults and the year out unless asked", () => {
    expect(agentRecordHref(AGENT, null)).toBe(`/staff/agents/${AGENT}`)
    expect(agentRecordHref(AGENT, 2027)).toBe(`/staff/agents/${AGENT}?year=2027`)
  })

  it("reads back what it writes", () => {
    const written: Partial<StudentsState> = {
      q: "amina",
      applied: "2026-07-01",
      fee: { keep: true, values: ["Paid"] },
      status: { keep: false, values: ["Closed"] },
      sort: { key: "class", dir: "asc" },
      page: 2,
      open: "1ead0000-0000-4000-8000-000000000001",
    }
    const href = agentRecordHref(AGENT, 2026, written)
    const params = new URL(href, "https://portal.example.test").searchParams
    expect(parseStudentsYear(params)).toBe(2026)
    expect(parseStudents(params)).toEqual(state(written))
  })

  it("drops what it can't read", () => {
    const params = new URLSearchParams("year=abc&sort=age&dir=up&applied=yesterday&open=nope&page=-3")
    expect(parseStudentsYear(params)).toBeUndefined()
    expect(parseStudents(params)).toEqual(state())
  })
})

describe("Back", () => {
  it("passes the record's own year and table steps to reach the list", () => {
    const site = "https://portal.example.test"
    const urls = [
      `${site}/staff/agents?status=Approved`,
      `${site}/staff/agents/${AGENT}`,
      `${site}/staff/agents/${AGENT}?year=2026`,
      `${site}/staff/agents/${AGENT}?year=2025&q=amina&open=1ead0000-0000-4000-8000-000000000001`,
    ]
    expect(pageBefore(urls, 3, RECORD_STEPS)).toEqual({ steps: 3, path: "/staff/agents" })
  })
})
