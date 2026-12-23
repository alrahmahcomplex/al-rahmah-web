// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { LeadClass } from "@/lib/services/leads"

// Home's Seats tab follows `?year=` (#605). The page, dashboard-seats and the
// chart card run for real, over a school with these years:
// 2027 is the admission year and the one Seats opens on, and its STD 1 is full;
// 2028 has a Fee schedule and an open STD 2; 2029 has a Fee schedule and no
// stream; 2030 has applicants and no Fee schedule.
const school = vi.hoisted(() => ({
  schedules: [2027, 2028, 2029] as number[],
  figuresRead: [] as number[],
  figuresFail: null as number | null,
}))
const SEATS: Record<number, { className: LeadClass; seats: number; full: number }> = {
  2027: { className: "STD 1", seats: 10, full: 10 },
  2028: { className: "STD 2", seats: 20, full: 5 },
}

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/staff",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/app/staff/session", () => ({
  requireStaff: async () => ({ permissions: ["leads.view", "payments.view", "school.primary"] }),
}))
vi.mock("@/app/staff/_home/activity-log", () => ({ ActivityLog: () => null, ActivitySkeleton: () => null }))
vi.mock("@/app/staff/_home/find-family", () => ({ FindFamily: () => null }))
vi.mock("@/lib/services/staff-admin", () => ({ getMyNotices: async () => ({ ok: true, data: [] }) }))
vi.mock("@/lib/services/follow-ups", () => ({ getOverdueCount: async () => ({ ok: true, data: 0 }) }))
vi.mock("@/lib/services/discounts", () => ({ countPendingDiscountRequests: async () => ({ ok: true, data: 0 }) }))
vi.mock("@/lib/services/home-stats", () => {
  const none = async () => ({ ok: true, data: {} })
  return { countInterviewsByDay: none, countRegistrationsByDay: none }
})
vi.mock("@/lib/services/home-charts", () => ({
  getAdmissionYears: async () => ({ ok: true, data: [2027, 2028, 2029, 2030] }),
  // Only 2027 has applicants to draw, so the other years have the Seats tab or none.
  getHomeChartCounts: async (_: unknown, year: number) => ({
    ok: true,
    data:
      year === 2027
        ? {
            months: [{ month: "2027-01", count: 1 }],
            classes: [{ className: "STD 1", count: 1 }],
            statuses: [{ status: "Applied", count: 1 }],
            sources: [{ source: "walk_in", count: 1 }],
            total: 1,
          }
        : { months: [], classes: [], statuses: [], sources: [], total: 0 },
  }),
}))
vi.mock("@/lib/services/fees", () => ({
  listFeeSchedules: async () => ({ ok: true, data: school.schedules.map((year) => ({ year })) }),
}))
vi.mock("@/lib/services/streams", () => ({
  getYearStreams: async (_: unknown, year: number) => {
    const at = SEATS[year]
    const free = !!at && at.full < at.seats
    const stream = { id: `s${year}`, label: "A", takes: "Mixed", position: 1 }
    return {
      ok: true,
      data: {
        year,
        requests: [],
        classes: at ? [{ className: at.className, streams: [stream], waiting: [], freeForAny: free, freeForBoy: free, freeForGirl: free }] : [],
      },
    }
  },
}))
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: { schedule_year: number }) => {
      if (name === "has_permission") return { data: true, error: null }
      if (name !== "year_seat_figures") throw new Error(`unexpected rpc ${name}`)
      const year = args.schedule_year
      school.figuresRead.push(year)
      if (school.figuresFail === year) return { data: null, error: { message: "down", code: "500" } }
      const none = { first_instalment: 0, deposit: 0, occupied: 0, over: 0 }
      const at = SEATS[year]
      const stream = at && { id: `s${year}`, label: "A", takes: "Mixed", seats: at.seats, full: at.full, free: at.seats - at.full, ...none }
      return { data: { classes: at ? [{ class_name: at.className, streams: [stream], full: at.full, waiting: 0, ...none }] : [] }, error: null }
    },
  }),
}))

import HomePage from "@/app/staff/(home)/page"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-10T09:00:00Z") })
  school.schedules = [2027, 2028, 2029]
  school.figuresRead = []
  school.figuresFail = null
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const home = (year?: number) => HomePage({ searchParams: Promise.resolve(year ? { year: String(year) } : {}) })
async function openHome(year?: number) {
  return render(await home(year))
}
const charts = () => screen.getByRole("region", { name: "Charts" })
const seatsTab = () => within(charts()).queryByRole("tab", { name: "Seats" })
/** Each capsule's address on the Seats tab. */
function capsules(): (string | null)[] {
  fireEvent.click(seatsTab()!)
  return within(charts())
    .getAllByRole("link")
    .map((link) => link.getAttribute("href"))
}
const failed = () => screen.queryByText(/The numbers could not be counted/)
const shortcut = () => screen.getAllByRole("link").find((link) => link.getAttribute("href") === "/staff/seats")

describe("Home's Seats tab", () => {
  it("shows the current admission year without ?year=, reading its seats once", async () => {
    await openHome()
    expect(capsules()).toEqual(["/staff/seats/2027/std-1"])
    expect(school.figuresRead).toEqual([2027])
  })

  it("shows the year picked, and each class opens in that year", async () => {
    await openHome(2028)
    expect(capsules()).toEqual(["/staff/seats/2028/std-2"])
    expect(within(charts()).queryByRole("link", { name: /STD 2.*15 empty/ })).not.toBeNull()
  })

  it.each([
    [2029, "no stream"],
    [2030, "no Fee schedule"],
  ])("is left out for %i, a year with %s", async (year) => {
    await openHome(year)
    expect(seatsTab()).toBeNull()
    expect(failed()).toBeNull()
  })

  it("is left out while the current admission year has no Fee schedule, though Seats opens on an earlier year", async () => {
    vi.setSystemTime(new Date("2027-06-01T09:00:00Z"))
    school.schedules = [2027]
    await openHome()
    expect(seatsTab()).toBeNull()
    expect(shortcut()?.textContent).toContain("STD 1 needs a new stream")
  })

  it("keeps the tab, its chart and its key together while the year changes in place", async () => {
    const { rerender } = await openHome(2027)
    capsules()
    const shown = () => ({
      tab: within(charts()).queryByRole("tab", { selected: true })?.textContent ?? null,
      capsules: within(charts()).queryAllByRole("link").length,
      key: within(charts()).queryByText("Over the seats") !== null,
    })
    expect(shown()).toEqual({ tab: "Seats", capsules: 1, key: true })
    // 2030 has no tab at all.
    rerender(await home(2030))
    expect(shown()).toEqual({ tab: null, capsules: 0, key: false })
    rerender(await home(2027))
    expect(shown()).toEqual({ tab: "Seats", capsules: 1, key: true })
    fireEvent.click(within(charts()).getByRole("tab", { name: "Sources" }))
    expect(shown()).toEqual({ tab: "Sources", capsules: 0, key: false })
  })

  it("says so when the picked year's seats can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    school.figuresFail = 2028
    await openHome(2028)
    expect(seatsTab()).toBeNull()
    expect(failed()).not.toBeNull()
  })
})

describe("Home's Seats shortcut", () => {
  it.each([undefined, 2028, 2030])("keeps the caption of the year Seats opens on with ?year=%s", async (year) => {
    await openHome(year)
    expect(shortcut()?.textContent).toContain("STD 1 needs a new stream")
  })
})
