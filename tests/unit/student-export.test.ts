import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  EXPORT_PRESETS,
  cellText,
  studentsCsv,
  tierNeeded,
} from "@/lib/services/student-export"

// The export's columns, presets and CSV, without the database.

describe("the export columns", () => {

  it("make presets that need the tier they show", () => {
    const need = Object.fromEntries(EXPORT_PRESETS.filter((p) => p.columns.length > 0).map((p) => [p.key, tierNeeded(p.columns)]))
    expect(need).toEqual({ class: "view", calls: "contact", codes: "view", full: "full" })
  })
})

describe("the CSV", () => {
  it("writes yes and no, dates at the school, and nothing for empty values", () => {
    expect(cellText("imported", true)).toBe("yes")
    expect(cellText("pre_form_one", false)).toBe("no")
    expect(cellText("status_since", "2026-11-08T22:30:00+00:00")).toBe("2026-11-09")
    expect(cellText("interview_score", 72.5)).toBe("72.5")
    expect(cellText("guardian_whatsapp", null)).toBe("")
  })

  it("names the headers and guards formulas", () => {
    const csv = studentsCsv({ columns: ["admission_number", "student_name"], rows: [["ADMSN-90001", "=HYPERLINK(1)"]] })
    expect(csv).toBe("Admission Number,Student name\r\nADMSN-90001,'=HYPERLINK(1)\r\n")
  })

})
