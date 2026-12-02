import { describe, expect, it } from "vitest"

import { askedWhen, givablePermissions, requestAdds } from "@/app/staff/roles/access-requests"

// Staff and roles' side of access requests (#619).

describe("givablePermissions", () => {
  const shown = ["leads.view", "leads.create", "leads.import", "visits.record", "payments.view", "reports.view"] as const

  it("gives the Super Admin every box", () => {
    expect(givablePermissions([...shown], { superAdmin: true, permissions: [] })).toEqual([...shown])
  })

  it("gives someone who manages a role only what their own role holds", () => {
    expect(givablePermissions([...shown], { superAdmin: false, permissions: ["leads.view", "reports.view", "audit.view"] })).toEqual([
      "leads.view",
      "reports.view",
    ])
  })

  it("leaves out a box that would select one their role doesn't hold", () => {
    // Record campus visits selects View school-fee payments with it.
    expect(givablePermissions([...shown], { superAdmin: false, permissions: ["visits.record", "leads.view"] })).toEqual(["leads.view"])
    expect(
      givablePermissions([...shown], { superAdmin: false, permissions: ["visits.record", "payments.view", "leads.import", "leads.create"] }),
    ).toEqual(["leads.create", "leads.import", "visits.record", "payments.view"])
  })
})

describe("askedWhen", () => {
  const now = new Date("2026-12-03T10:00:00Z") // 13:00 in Tanzania

  it("says today and the time, in Tanzania time", () => {
    expect(askedWhen("2026-12-03T06:14:00Z", now)).toBe("today 09:14")
  })

  it("says the date and the time for an earlier day", () => {
    expect(askedWhen("2026-12-02T13:40:00Z", now)).toBe("2 Dec 16:40")
    // 22:30 on 2 Dec in UTC is already 3 Dec in Tanzania.
    expect(askedWhen("2026-12-02T22:30:00Z", now)).toBe("today 01:30")
  })
})

describe("requestAdds", () => {
  it("offers an Add for each permission asked for that isn't selected and the reader can give", () => {
    expect(requestAdds(["reports.view", "leads.export"], ["leads.view"], ["leads.view", "reports.view", "leads.export"])).toEqual({
      adds: ["reports.view", "leads.export"],
      selected: false,
    })
  })

  it("offers nothing the reader can't give, and nothing for a box not on the page yet", () => {
    expect(requestAdds(["school.primary", "reports.view"], [], ["leads.view"])).toEqual({ adds: [], selected: false })
  })

  it("says so once every permission asked for is selected", () => {
    expect(requestAdds(["reports.view"], ["leads.view", "reports.view"], ["reports.view"])).toEqual({ adds: [], selected: true })
  })
})
