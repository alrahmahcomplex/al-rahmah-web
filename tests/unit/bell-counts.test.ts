import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const services = vi.hoisted(() => ({ getBellCounts: vi.fn() }))

vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/lib/services/bell-counts", () => ({ getBellCounts: services.getBellCounts }))

import { BELL_SCREENS } from "@/app/staff/bell-screens"
import { bellPending, requestCounts } from "@/app/staff/nav-counts"

// The bell's number (#322): Pending discount requests (Sibling ones too,
// #310) and Pending reopening requests, read in one call. Since the old shell
// went (#332) the layout reads only these two counts.
const MANAGER = { permissions: ["leads.view", "discounts.approve", "reopenings.approve"] as never[] }

beforeEach(() => {
  vi.clearAllMocks()
  services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 3, reopeningRequests: 3 } })
})

describe("the bell's counts", () => {
  it("counts discount requests, Sibling ones included, and reopening requests, in one call", async () => {
    const counts = await requestCounts(MANAGER)
    expect(counts).toEqual({ "/staff/discounts": 3, "/staff/reopenings": 3 })
    expect(bellPending(BELL_SCREENS, counts)).toBe(6)
    expect(services.getBellCounts).toHaveBeenCalledTimes(1)
  })

  it("leaves out a count the database withholds", async () => {
    services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 3, reopeningRequests: null } })
    expect(await requestCounts(MANAGER)).toEqual({ "/staff/discounts": 3 })
  })

  it("leaves out the counts when they can't be read", async () => {
    services.getBellCounts.mockResolvedValue({ ok: false, error: "unavailable" })
    const counts = await requestCounts(MANAGER)
    expect(counts).toEqual({})
    expect(bellPending(BELL_SCREENS, counts)).toBe(0)
  })

  it("asks nothing of a role that decides no requests", async () => {
    for (const permissions of [["leads.view"], ["reopenings.approve"], []]) {
      expect(await requestCounts({ permissions: permissions as never[] })).toEqual({})
    }
    expect(services.getBellCounts).not.toHaveBeenCalled()
  })

  it("counts discount requests for a role that may approve them without viewing leads", async () => {
    services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 5, reopeningRequests: null } })
    const approver = { permissions: ["discounts.approve"] as never[] }
    const counts = await requestCounts(approver)
    expect(counts).toEqual({ "/staff/discounts": 5 })
    expect(bellPending(["/staff/discounts"], counts)).toBe(5)
  })

  it("adds only the screens the bell stands for", () => {
    expect(bellPending(["/staff/reopenings"], { "/staff/discounts": 4, "/staff/reopenings": 2 })).toBe(2)
  })
})
