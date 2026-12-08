import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
import { parseExportRequest } from "@/app/staff/applicants/export/parse"
import { exportParams, type ExportRequest } from "@/app/staff/applicants/export-query"
import { EXPORT_PRESETS } from "@/lib/services/student-export"

// The export sheet's form and the route that reads it: what the sheet sends
// is what the route exports, and nothing else.

const FIRST = "b0000000-0000-4000-8000-000000000001"
const SECOND = "b0000000-0000-4000-8000-000000000002"

function request(overrides: Partial<ExportRequest>): ExportRequest {
  return { preset: "class", choices: [], scope: "shown", shownIds: [FIRST], ...overrides }
}

// Builds the query string as the form would, then reads it back.
function roundTrip(overrides: Partial<ExportRequest>) {
  return parseExportRequest(new URLSearchParams(exportParams(request(overrides))))
}

describe("reading the export query back", () => {
  it("gives a preset its own columns", () => {
    for (const preset of EXPORT_PRESETS.filter((each) => each.key !== "custom")) {
      expect(roundTrip({ preset: preset.key })?.columns).toEqual(preset.columns)
    }
  })

  it("gives Choose columns the ticked choices' columns, in the columns' order", () => {
    expect(roundTrip({ preset: "custom", choices: ["phone", "adm", "ifee"] })?.columns).toEqual([
      "admission_number",
      "guardian_phone",
      "interview_fee_status",
      "interview_fee_amount",
    ])
  })

  it("exports the list as filtered now as exactly the applicants it shows", () => {
    expect(roundTrip({ shownIds: [SECOND, FIRST] })?.filters).toEqual({ leadIds: [SECOND, FIRST] })
    expect(roundTrip({ shownIds: [FIRST.toUpperCase()] })?.filters).toEqual({ leadIds: [FIRST] })
  })

  it("exports a year or every applicant with closed ones included", () => {
    expect(roundTrip({ scope: "year", year: 2027 })?.filters).toEqual({ closure: "all", enrollmentYear: 2027 })
    expect(roundTrip({ scope: "all" })?.filters).toEqual({ closure: "all" })
  })
})
