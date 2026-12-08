import { describe, expect, it } from "vitest"

import { monthsTab, seatsTabOf, sourcesTab, type SeatsTabClass } from "@/app/staff/_home/charts"
import { APPLICATION_SOURCES, type ApplicationSource, type HomeChartCounts } from "@/lib/services/home-charts"
import { LEAD_CLASSES, LEAD_STATUSES, type LeadClass, type LeadStatus } from "@/lib/services/leads"

// Home's chart card (#405, #518), as the owner's chart-card prototype
// (24tWDhYZ28Qs6CsJowG1h9) draws it.

// `months` are consecutive months from `from` (YYYY-MM). A month with none is
// left out, as the database leaves it out.
function counts({
  classes = {},
  months = [],
  from = "2026-01",
  sources = {},
  statuses = {},
}: {
  classes?: Partial<Record<LeadClass, number>>
  months?: number[]
  from?: string
  sources?: Partial<Record<ApplicationSource, number>>
  statuses?: Partial<Record<LeadStatus, number>>
}): HomeChartCounts {
  const [y, m] = from.split("-").map(Number)
  const rows = months.flatMap((count, i) => {
    const at = new Date(Date.UTC(y, m - 1 + i, 1))
    return count > 0 ? [{ month: `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`, count }] : []
  })
  return {
    months: rows,
    classes: LEAD_CLASSES.map((className) => ({ className, count: classes[className] ?? 0 })),
    statuses: LEAD_STATUSES.map((status) => ({ status, count: statuses[status] ?? 0 })),
    sources: APPLICATION_SOURCES.map((source) => ({ source, count: sources[source] ?? 0 })),
    total: rows.reduce((sum, row) => sum + row.count, 0),
  }
}

// v38's numbers, January to November 2026, for the admission year 2027.
const V38 = counts({
  classes: { "DAY CARE": 6, "KG 1": 9, "KG 2": 11, "STD 1": 18, "STD 2": 8, "STD 3": 7, "STD 4": 9, "STD 5": 6, "STD 6": 12, "STD 7": 5, "FORM 1": 21, "FORM 2": 7, "FORM 3": 3, "FORM 4": 2 },
  months: [4, 6, 9, 14, 11, 8, 10, 16, 21, 18, 11],
  sources: { admission_form: 74, agent_code: 31, promo_code: 12, walk_in: 11 },
})

const seat = (className: LeadClass, seats: number, paid: number, partial: number, occupied = 0): SeatsTabClass => {
  const free = Math.max(0, seats - paid - partial - occupied)
  return { className, seats, paid, partial, occupied, free, full: free === 0 }
}

describe("Months", () => {

  it("adds the same month of different calendar years together, so every applicant is counted", () => {
    // 2026's applicants: from June 2025 to May 2026, and one late in September 2026.
    const year = counts({ months: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 0, 0, 2], from: "2025-06" })
    const tab = monthsTab(year, "2026-11-15", false)!
    expect(tab.points.map((point) => point.value)).toEqual([11, 12, 13, 14, 15, 4, 5, 6, 7 + 2, 8, 9, 10])
    expect(tab.points.reduce((sum, point) => sum + point.value, 0)).toBe(year.total)
  })
})

describe("Seats", () => {
  it("holds each class's paid and part-paid seats, its free seats, and the tooltip's words", () => {
    const tab = seatsTabOf([seat("DAY CARE", 20, 9, 5), seat("STD 6", 35, 30, 5)])!
    expect(tab.points.map((point) => [point.short, point.value, point.paid, point.partial, point.free, point.full])).toEqual([
      ["DAY CARE", 14, 9, 5, 6, false],
      ["STD 6", 35, 30, 5, 0, true],
    ])
    expect(tab.points[0].tip).toEqual({ number: "14 of 20", words: "DAY CARE · 9 paid in full, 5 partial payment" })
  })

  it("counts current students who have not paid as seats filled, so filled and empty add up to the seats (#581)", () => {
    const tab = seatsTabOf([seat("STD 1", 40, 6, 4, 25), seat("FORM 1", 30, 0, 0, 30), seat("KG 1", 20, 2, 1, 1)])!
    expect(tab.points.map((point) => [point.short, point.value, point.occupied, point.free, point.full])).toEqual([
      ["STD 1", 35, 25, 5, false],
      ["FORM 1", 30, 30, 0, true],
      ["KG 1", 4, 1, 16, false],
    ])
    for (const point of tab.points) expect(point.value + point.free).toBe(point.seats)
    expect(tab.points[0].tip).toEqual({ number: "35 of 40", words: "STD 1 · 6 paid in full, 4 partial payment, 25 current students" })
    expect(tab.points[2].tip.words).toBe("KG 1 · 2 paid in full, 1 partial payment, 1 current student")
  })
})

describe("Sources", () => {
  it("lists the four sources with number and percent, and the total for the middle", () => {
    const tab = sourcesTab(V38)!
    expect(tab.total).toBe(128)
    expect(tab.points.map((point) => [point.label, point.value, point.percent])).toEqual([
      ["Admission form", 74, 58],
      ["Agents’ Discount codes", 31, 24],
      ["Promo codes", 12, 9],
      ["Walk-in at the desk", 11, 9],
    ])
    expect(tab.points[0].tip).toEqual({ number: "74 · 58%", words: "Admission form" })
  })
})
