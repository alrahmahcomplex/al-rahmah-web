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

beforeEach(() => {
  vi.clearAllMocks()
  services.getBellCounts.mockResolvedValue({ ok: true, data: { discountRequests: 3, reopeningRequests: 3, accessRequests: 0 } })
})

describe("the bell's counts", () => {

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
})
