import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { studentsCsv } from "@/lib/services/student-export"

// The full export's CSV, without the database.

describe("the CSV", () => {
  it("names the headers and guards formulas", () => {
    const csv = studentsCsv({ columns: ["admission_number", "student_name"], rows: [["ADMSN-90001", "=HYPERLINK(1)"]] })
    expect(csv).toBe("Admission Number,Student name\r\nADMSN-90001,'=HYPERLINK(1)\r\n")
  })
})
