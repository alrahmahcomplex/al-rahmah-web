import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  EXPORT_PRESETS,
  holdsTier,
  studentsCsv,
  tierNeeded,
} from "@/lib/services/student-export"

// The export's columns, presets and CSV, without the database.

describe("the export columns", () => {
  it("make presets that need the tier they show", () => {
    const need = Object.fromEntries(EXPORT_PRESETS.filter((p) => p.columns.length > 0).map((p) => [p.key, tierNeeded(p.columns)]))
    expect(need).toEqual({ class: "view", calls: "contact", codes: "view", full: "full" })
  })

  it("show a tier only to whoever the database gives it", () => {
    const staff = { permissions: ["leads.view"], superAdmin: false }
    const manager = { permissions: ["leads.view", "leads.export"], superAdmin: false }
    const owner = { permissions: ["leads.view", "leads.export"], superAdmin: true }
    expect([holdsTier("view", staff), holdsTier("contact", staff), holdsTier("full", staff)]).toEqual([true, false, false])
    expect([holdsTier("contact", manager), holdsTier("full", manager)]).toEqual([true, false])
    expect(holdsTier("full", owner)).toBe(true)
  })
})

describe("the CSV", () => {
  it("names the headers and guards formulas", () => {
    const csv = studentsCsv({ columns: ["admission_number", "student_name"], rows: [["ADMSN-90001", "=HYPERLINK(1)"]] })
    expect(csv).toBe("Admission Number,Student name\r\nADMSN-90001,'=HYPERLINK(1)\r\n")
  })
})
