import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { checkInView, dayLabel } from "@/app/staff/_home/check-in-search"
import { checkInQuery, type CheckInSearch, type WaitingChild } from "@/lib/services/check-in-search"

// Home's check-in bar as you type (prototype TP1NeoihcdmrhDAmnuuPXY v1): what
// the words ask the search for, and the rows the bar draws from its answer.

describe("checkInQuery", () => {
  test("a full Admission Number, however it is typed, asks for that applicant alone", () => {
    for (const typed of ["ADMSN-00312", "admsn-00312", " 00312 ", "ADMSN 00312", "admsn00312"]) {
      expect(checkInQuery(typed), typed).toEqual({ number: "ADMSN-00312" })
    }
  })

  test("part of a number, with or without ADMSN- and its leading zeros, is searched as its digits", () => {
    expect(checkInQuery("ADMSN-312")).toEqual({ words: "312" })
    expect(checkInQuery("admsn 31")).toEqual({ words: "31" })
    expect(checkInQuery("0031")).toEqual({ words: "0031" })
    expect(checkInQuery("amina ADMSN-312")).toEqual({ words: "amina 312" })
  })

  test("names are searched as typed; nothing typed asks for nothing", () => {
    expect(checkInQuery("amina kombo")).toEqual({ words: "amina kombo" })
    expect(checkInQuery("admsn")).toEqual({ words: "admsn" })
    expect(checkInQuery("   ")).toBeNull()
  })
})

const child = (over: Partial<WaitingChild>): WaitingChild => ({
  leadId: "l1",
  admissionNumber: "ADMSN-00312",
  studentName: "Aminata Rashidi Kombo",
  className: "KG 2",
  sentOn: "2026-11-21",
  familyWaiting: 1,
  ...over,
})
const answer = (rows: WaitingChild[], checkedIn: CheckInSearch["checkedIn"] = null): CheckInSearch => ({ count: rows.length, rows, checkedIn, currentStudent: null })
const TODAY = "2026-11-29"
const mayCheckIn = (leadId: string) => `/staff/check-in/${leadId}`
const mayNot = () => null

describe("checkInView", () => {
  test("a row: the name in capitals with the typed starts marked, the number, class and day applied", () => {
    const view = checkInView("amin kom", answer([child({})]), TODAY, mayCheckIn)
    expect(view).toEqual({
      kind: "rows",
      count: 1,
      rows: [
        {
          key: "l1",
          href: "/staff/check-in/l1",
          title: { text: "AMINATA RASHIDI KOMBO", marks: [[0, 4], [16, 19]] },
          caption: [
            { text: "ADMSN-00312", marks: [] },
            { text: "KG 2", marks: [] },
            { text: "Applied 21 Nov", marks: [] },
          ],
          family: null,
        },
      ],
    })
  })

  test("a number typed marks the Admission Number, not the name", () => {
    for (const typed of ["312", "ADMSN-312", "ADMSN-00312", "00312"]) {
      const view = checkInView(typed, answer([child({})]), TODAY, mayCheckIn)
      if (view.kind !== "rows") throw new Error("no rows")
      expect(view.rows[0].caption[0].marks, typed).toEqual([[0, 11]])
      expect(view.rows[0].title.marks, typed).toEqual([])
    }
  })

  test("brothers and sisters each show Family of N; an only child shows none", () => {
    const view = checkInView("kombo", answer([child({ leadId: "a", familyWaiting: 2 }), child({ leadId: "b", familyWaiting: 2 }), child({ leadId: "c" })]), TODAY, mayCheckIn)
    if (view.kind !== "rows") throw new Error("no rows")
    expect(view.rows.map((row) => row.family)).toEqual([2, 2, null])
  })

  test("staff who may not check in open the student's record, as Find the family does", () => {
    const view = checkInView("kombo", answer([child({})]), TODAY, mayNot)
    if (view.kind !== "rows") throw new Error("no rows")
    expect(view.rows[0].href).toBe("/staff/applicants/l1")
  })

  test("an applicant already checked in opens their record and says when the visit was", () => {
    expect(checkInView("ADMSN-00117", answer([], { leadId: "d", studentName: "Juma Ali Mwinyi", visitDate: "2026-11-14" }), TODAY, mayCheckIn)).toEqual({
      kind: "checked-in",
      name: "JUMA ALI MWINYI",
      visitedOn: "14 Nov",
      href: "/staff/applicants/d",
    })
    expect(checkInView("zzq", answer([]), TODAY, mayCheckIn)).toEqual({ kind: "none" })
  })

  test("a current student's exact Admission Number opens their page, with no check-in", () => {
    const found: CheckInSearch = { ...answer([]), currentStudent: { leadId: "c", studentName: "Yusuf Omar Khamis" } }
    expect(checkInView("ADMSN-48213", found, TODAY, mayCheckIn)).toEqual({ kind: "current-student", name: "YUSUF OMAR KHAMIS", href: "/staff/applicants/c" })
  })

  test("a day in another year carries its year", () => {
    expect(dayLabel("2026-11-21", TODAY)).toBe("21 Nov")
    expect(dayLabel("2025-12-30", TODAY)).toBe("30 Dec 2025")
  })
})
