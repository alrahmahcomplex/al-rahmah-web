import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { checkInView } from "@/app/staff/_home/check-in-search"
import { type CheckInSearch, type WaitingChild } from "@/lib/services/check-in-search"
const answer = (rows: WaitingChild[], checkedIn: CheckInSearch["checkedIn"] = null): CheckInSearch => ({ count: rows.length, rows, checkedIn, currentStudent: null })
const TODAY = "2026-11-29"
const mayCheckIn = (leadId: string) => `/staff/check-in/${leadId}`

describe("checkInView", () => {

  test("a current student's exact Admission Number opens their page, with no check-in", () => {
    const found: CheckInSearch = { ...answer([]), currentStudent: { leadId: "c", studentName: "Yusuf Omar Khamis" } }
    expect(checkInView("ADMSN-48213", found, TODAY, mayCheckIn)).toEqual({ kind: "current-student", name: "YUSUF OMAR KHAMIS", href: "/staff/applicants/c" })
  })
})
