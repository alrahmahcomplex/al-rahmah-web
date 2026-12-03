import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const services = vi.hoisted(() => ({ getBellCounts: vi.fn() }))

vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/lib/services/bell-counts", () => ({ getBellCounts: services.getBellCounts }))

import { BELL_SCREENS } from "@/app/staff/bell-screens"
import { bellPending, requestCounts } from "@/app/staff/nav-counts"

// The bell's number (#322): Pending discount requests (Sibling ones too,
// #310) and Pending reopening requests, read in one call. Since the old shell
// went (#332) the layout reads only these counts; access requests (#619)
// come in the same call for whoever manages staff.
const NOBODY = { superAdmin: false, managedRoleIds: [] as string[] }
const MANAGER = { ...NOBODY, permissions: ["leads.view", "discounts.approve", "reopenings.approve"] as never[] }

beforeEach(() => {
  vi.clearAllMocks()
  services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 3, reopeningRequests: 3, accessRequests: 0 } })
})

describe("the bell's counts", () => {
  it("counts discount requests, Sibling ones included, and reopening requests, in one call", async () => {
    const counts = await requestCounts(MANAGER)
    expect(counts).toEqual({ "/staff/discounts": 3, "/staff/reopenings": 3 })
    expect(bellPending(BELL_SCREENS, counts)).toBe(6)
    expect(services.getBellCounts).toHaveBeenCalledTimes(1)
  })

  it("leaves out a count the database withholds", async () => {
    services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 3, reopeningRequests: null, accessRequests: 0 } })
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
      expect(await requestCounts({ ...NOBODY, permissions: permissions as never[] })).toEqual({})
    }
    expect(services.getBellCounts).not.toHaveBeenCalled()
  })

  it("counts discount requests for a role that may approve them without viewing leads", async () => {
    services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 5, reopeningRequests: null, accessRequests: 0 } })
    const approver = { ...NOBODY, permissions: ["discounts.approve"] as never[] }
    const counts = await requestCounts(approver)
    expect(counts).toEqual({ "/staff/discounts": 5 })
    expect(bellPending(["/staff/discounts"], counts)).toBe(5)
  })

  it("counts the access requests waiting for whoever manages staff, and only for them", async () => {
    services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: null, reopeningRequests: null, accessRequests: 2 } })
    const head = { superAdmin: false, managedRoleIds: ["r-sec"], permissions: ["leads.view"] as never[] }
    expect(await requestCounts(head)).toEqual({ "/staff/roles": 2 })
    expect(await requestCounts({ superAdmin: true, managedRoleIds: [], permissions: [] as never[] })).toEqual({ "/staff/roles": 2 })
    expect(bellPending(BELL_SCREENS, { "/staff/roles": 2 })).toBe(2)
    services.getBellCounts.mockClear()
    expect(await requestCounts({ ...NOBODY, permissions: ["leads.view"] as never[] })).toEqual({})
    expect(services.getBellCounts).not.toHaveBeenCalled()
  })

  it("adds only the screens the bell stands for", () => {
    expect(bellPending(["/staff/reopenings"], { "/staff/discounts": 4, "/staff/reopenings": 2 })).toBe(2)
  })
})
