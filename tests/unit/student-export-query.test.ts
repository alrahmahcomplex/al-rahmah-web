import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { exportOptions } from "@/app/staff/applicants/export/options"
import { EXPORT_REFUSALS, parseExportRequest, refusalOf, tooManyMessage } from "@/app/staff/applicants/export/parse"
import { exportParams, type ExportRequest } from "@/app/staff/applicants/export-query"
import { EXPORT_COLUMNS, EXPORT_PRESETS } from "@/lib/services/student-export"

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

describe("the export query", () => {
  it("sends every applicant the list shows, in its order, for the list as filtered now", () => {
    expect(exportParams(request({ shownIds: [SECOND, FIRST] }))).toEqual([
      ["preset", "class"],
      ["scope", "shown"],
      ["ids", `${SECOND},${FIRST}`],
    ])
  })

  it("leaves the list out for a year or every applicant", () => {
    expect(exportParams(request({ scope: "year", year: 2027, shownIds: [FIRST, SECOND] }))).toEqual([
      ["preset", "class"],
      ["scope", "year"],
      ["year", "2027"],
    ])
    expect(exportParams(request({ scope: "all" }))).toEqual([
      ["preset", "class"],
      ["scope", "all"],
    ])
  })

  it("sends the ticked choices only for Choose columns", () => {
    expect(exportParams(request({ preset: "custom", choices: ["adm", "phone"] }))).toEqual([
      ["preset", "custom"],
      ["scope", "shown"],
      ["col", "adm"],
      ["col", "phone"],
      ["ids", FIRST],
    ])
    expect(exportParams(request({ preset: "codes", choices: ["adm", "phone"] })).some(([key]) => key === "col")).toBe(false)
  })
})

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

  it("refuses an unknown preset, Choose columns with nothing ticked, and an unreadable scope", () => {
    expect(roundTrip({ preset: "everything" })).toBeNull()
    expect(roundTrip({ preset: "custom", choices: [] })).toBeNull()
    expect(roundTrip({ preset: "custom", choices: ["password"] })).toBeNull()
    expect(roundTrip({ scope: "year", year: undefined })).toBeNull()
    expect(parseExportRequest(new URLSearchParams("preset=class&scope=year&year=99"))).toBeNull()
    expect(parseExportRequest(new URLSearchParams("preset=class&scope=mine"))).toBeNull()
    expect(parseExportRequest(new URLSearchParams("preset=class"))).toBeNull()
  })

  it("exports the list as filtered now as exactly the applicants it shows", () => {
    expect(roundTrip({ shownIds: [SECOND, FIRST] })?.filters).toEqual({ leadIds: [SECOND, FIRST] })
    expect(roundTrip({ shownIds: [FIRST.toUpperCase()] })?.filters).toEqual({ leadIds: [FIRST] })
  })

  it("exports a year or every applicant with closed ones included", () => {
    expect(roundTrip({ scope: "year", year: 2027 })?.filters).toEqual({ closure: "all", enrollmentYear: 2027 })
    expect(roundTrip({ scope: "all" })?.filters).toEqual({ closure: "all" })
  })

  it("refuses a list as filtered now that names no one, something that isn't an id, or anyone twice", () => {
    expect(roundTrip({ shownIds: [] })).toBeNull()
    expect(parseExportRequest(new URLSearchParams("preset=class&scope=shown"))).toBeNull()
    expect(roundTrip({ shownIds: [FIRST, "not-an-id"] })).toBeNull()
    expect(roundTrip({ shownIds: [FIRST, FIRST] })).toBeNull()
  })
})

describe("what the export sheet offers", () => {
  const presetKeys = (access: { permissions: string[]; superAdmin: boolean }) => exportOptions(access).presets.map((each) => each.key)

  it("offers leads.view alone the applicant columns only", () => {
    const options = exportOptions({ permissions: ["leads.view"], superAdmin: false })
    expect(options.presets.map((each) => each.key)).toEqual(["class", "codes", "custom"])
    expect(options.tiers).toEqual({ view: true, contact: false, full: false })
  })

  it("adds Follow-up calls with leads.export, and Full data only for the Super Admin", () => {
    expect(presetKeys({ permissions: ["leads.view", "leads.export"], superAdmin: false })).toEqual(["class", "calls", "codes", "custom"])
    expect(presetKeys({ permissions: ["leads.view", "leads.export"], superAdmin: true })).toEqual(["class", "calls", "codes", "full", "custom"])
  })

  it("ticks each preset's columns in Choose columns and counts the CSV's columns", () => {
    const options = exportOptions({ permissions: ["leads.view", "leads.export"], superAdmin: true })
    const preset = (key: string) => options.presets.find((each) => each.key === key)!
    expect(preset("class").choices).toEqual(["adm", "name", "cls", "year", "db", "status"])
    expect(preset("calls").choices).toEqual(["adm", "name", "cls", "status", "since", "pname", "phone", "wa"])
    // Full data ticks every box, Boy or girl among them.
    expect(preset("full").choices).toContain("gender")
    expect(preset("full").columns).toBe(EXPORT_COLUMNS.length)
    expect(preset("full").tier).toBe("full")
    expect(preset("custom").columns).toBe(0)
    expect(options.choices.find((each) => each.key === "sfee")?.columns).toBe(3)
  })

  it("describes the presets in the applicant words", () => {
    const options = exportOptions({ permissions: ["leads.view", "leads.export"], superAdmin: true })
    for (const preset of options.presets) expect(preset.description).not.toMatch(/\blead/i)
  })
})

describe("the route's refusals", () => {
  it("answers each refusal with its status", () => {
    expect(refusalOf({ kind: "forbidden" })).toEqual({ status: 403, text: EXPORT_REFUSALS.forbidden })
    expect(refusalOf({ kind: "invalid" })).toEqual({ status: 400, text: EXPORT_REFUSALS.invalid })
    expect(refusalOf({ kind: "unavailable" })).toEqual({ status: 503, text: EXPORT_REFUSALS.unavailable })
    expect(refusalOf({ kind: "too-many", rowCount: 5200 })).toEqual({ status: 413, text: tooManyMessage(5200) })
  })

  it("names the cap, and the count when the database gave it", () => {
    expect(tooManyMessage(5200)).toBe(
      "More applicants match (5,200) than one export holds, 5,000. Export one Enrollment year at a time, or filter the list first.",
    )
    expect(tooManyMessage(null)).toBe(
      "More applicants match than one export holds, 5,000. Export one Enrollment year at a time, or filter the list first.",
    )
  })
})
