import { describe, expect, it } from "vitest"

import {
  applicantsHref,
  EMPTY_BOARD,
  narrowed,
  NOT_ASSIGNED,
  parseBoard,
  passes,
  sortRows,
  type ApplicantRow,
  type BoardState,
} from "@/app/staff/applicants/board"
import { applicantsBackHref, recordFromApplicants } from "@/app/staff/applicants/record-link"
import { interviewsBackHref } from "@/app/staff/interviews/record-link"
import { searchTerms } from "@/lib/list-board"

// The Applicants list worked out in the browser (prototype D7FoCbSoow7QWMMDAf1MVf
// v5): what the address asks for, which rows pass, their order, and the way
// back from a record.

const ZAINABU = { id: "a0000000-0000-4000-8000-00000000000a", name: "ZAINABU MSHAMU" }
const REHEMA = { id: "a0000000-0000-4000-8000-00000000000b", name: "REHEMA JUMANNE" }
const BATCH = "b0000000-0000-4000-8000-000000000001"

function row(overrides: Partial<ApplicantRow>): ApplicantRow {
  return {
    id: "c0000000-0000-4000-8000-000000000001",
    admissionNumber: "ADMSN-00142",
    studentName: "AMINA JUMA MRISHO",
    className: "KG 2",
    dayOrBoarding: "Day",
    status: "Applied",
    closed: null,
    appliedOn: "2026-11-04",
    createdAt: "2026-11-04T07:00:00Z",
    referralCode: null,
    importBatchId: null,
    nextStep: "Record the visit",
    followUpOn: null,
    assignee: null,
    tags: [],
    ...overrides,
  }
}

const state = (overrides: Partial<BoardState>): BoardState => ({ ...EMPTY_BOARD, ...overrides })
const pass = (r: ApplicantRow, s: Partial<BoardState>, siblingIds: ReadonlySet<string> | null = null) => passes(r, state(s), searchTerms(s.q ?? ""), siblingIds)

describe("the address", () => {
  it("reads back what it writes", () => {
    const full = state({
      q: "amina",
      date: "2026-11-20",
      classes: ["STD 1", "KG 2"],
      status: ["Visited", "Applied"],
      db: "Boarding",
      assignee: [NOT_ASSIGNED, ZAINABU.id],
      importBatch: BATCH,
      sibling: "not_known",
      sort: { key: "followup", dir: "asc" },
      page: 3,
      rows: 100,
      open: REHEMA.id,
    })
    const href = applicantsHref(2027, full, null)
    expect(href).toBe(
      `/staff/applicants?year=2027&q=amina&date=2026-11-20&class=KG+2%2CSTD+1&status=applied%2Cvisited&db=boarding&assignee=none%2C${ZAINABU.id}&import=${BATCH}&sibling=not_known&sort=followup&dir=asc&page=3&rows=100&open=${REHEMA.id}`,
    )
    const read = parseBoard(new URLSearchParams(href.split("?")[1]))
    expect(read).toEqual({ ...full, classes: ["KG 2", "STD 1"], status: ["Applied", "Visited"] })
  })

  it("leaves defaults out, and with no year lets the page pick one", () => {
    expect(applicantsHref(null)).toBe("/staff/applicants")
    expect(applicantsHref(null, { q: "amina" })).toBe("/staff/applicants?q=amina")
    expect(applicantsHref(2027)).toBe("/staff/applicants?year=2027")
  })

  it("drops what it can't read", () => {
    const read = parseBoard(
      new URLSearchParams("status=lost,applied&class=STD+9&db=weekly&assignee=someone,none&import=not-a-batch&sibling=everyone&sort=age&dir=up&page=0&open=x"),
    )
    expect(read).toEqual(state({ status: ["Applied"], assignee: [NOT_ASSIGNED] }))
  })
})

describe("which applicants pass", () => {
  it("finds a name by the start of any of its words, or the Admission Number", () => {
    expect(pass(row({}), { q: "mris ami" })).toBe(true)
    expect(pass(row({}), { q: "142" })).toBe(true)
    expect(pass(row({}), { q: "uma" })).toBe(false)
  })

  it("takes several statuses at once", () => {
    expect(pass(row({ status: "Visited" }), { status: ["Applied", "Visited"] })).toBe(true)
    expect(pass(row({ status: "Enrolled" }), { status: ["Applied", "Visited"] })).toBe(false)
  })

  it("filters by the day applied, the class and day or boarding", () => {
    expect(pass(row({}), { date: "2026-11-04", classes: ["KG 2"], db: "Day" })).toBe(true)
    expect(pass(row({}), { date: "2026-11-05" })).toBe(false)
    expect(pass(row({}), { db: "Boarding" })).toBe(false)
  })

  it("shows the ones nobody has yet, or one person's", () => {
    const mine = row({ assignee: ZAINABU })
    const nobody = row({})
    expect(pass(nobody, { assignee: [NOT_ASSIGNED] })).toBe(true)
    expect(pass(mine, { assignee: [NOT_ASSIGNED] })).toBe(false)
    expect(pass(mine, { assignee: [ZAINABU.id] })).toBe(true)
    expect(pass(mine, { assignee: [REHEMA.id] })).toBe(false)
    expect(pass(mine, { assignee: [NOT_ASSIGNED, ZAINABU.id] })).toBe(true)
  })

  it("keeps a link's list: one import's applicants, or a Reports count's", () => {
    const imported = row({ importBatchId: BATCH })
    expect(pass(imported, { importBatch: BATCH })).toBe(true)
    expect(pass(row({}), { importBatch: BATCH })).toBe(false)
    expect(pass(imported, { sibling: "not_known" }, new Set([imported.id]))).toBe(true)
    expect(pass(imported, { sibling: "not_known" }, new Set())).toBe(false)
    expect(narrowed(state({ importBatch: BATCH }))).toBe(true)
    expect(narrowed(EMPTY_BOARD)).toBe(false)
  })
})

describe("the order", () => {
  const older = row({ id: "c0000000-0000-4000-8000-000000000002", createdAt: "2026-11-01T07:00:00Z", followUpOn: "2026-12-09", assignee: REHEMA })
  const newer = row({ id: "c0000000-0000-4000-8000-000000000003", createdAt: "2026-11-20T07:00:00Z", followUpOn: "2026-12-02", assignee: ZAINABU })
  const none = row({ id: "c0000000-0000-4000-8000-000000000004", createdAt: "2026-11-10T07:00:00Z" })

  it("puts the newest application first", () => {
    expect(sortRows([older, none, newer], null).map((r) => r.id)).toEqual([newer.id, none.id, older.id])
  })

  it("sorts the follow-up soonest first, and leaves the ones with none last either way", () => {
    expect(sortRows([older, none, newer], { key: "followup", dir: "asc" }).map((r) => r.id)).toEqual([newer.id, older.id, none.id])
    expect(sortRows([older, none, newer], { key: "followup", dir: "desc" }).map((r) => r.id)).toEqual([older.id, newer.id, none.id])
  })

  it("sorts the assignee by name, the unassigned last", () => {
    expect(sortRows([newer, none, older], { key: "assignee", dir: "asc" }).map((r) => r.id)).toEqual([older.id, newer.id, none.id])
  })
})

describe("the way back from a record", () => {
  it("leads back to the same list, without the open sheet", () => {
    const list = applicantsHref(2027, { q: "amina", status: ["Visited"] }, null)
    const record = recordFromApplicants(REHEMA.id, list)
    const from = new URLSearchParams(record.split("?")[1]).get("from")!
    expect(applicantsBackHref(from)).toBe("/staff/applicants?year=2027&q=amina&status=visited&rows=50")
  })

  it("is not Interviews' way back, nor Applicants' from elsewhere", () => {
    const from = new URLSearchParams(recordFromApplicants(REHEMA.id, applicantsHref(2027)).split("?")[1]).get("from")!
    expect(interviewsBackHref(from)).toBeNull()
    expect(applicantsBackHref("year=2027")).toBeNull()
    expect(applicantsBackHref(undefined)).toBeNull()
  })
})
