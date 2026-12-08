import { describe, expect, it } from "vitest"

import {
  EMPTY_BOARD,
  narrowed,
  passes,
  type ApplicantRow,
  type BoardState,
} from "@/app/staff/applicants/board"
import { searchTerms } from "@/lib/list-board"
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

describe("which applicants pass", () => {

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
