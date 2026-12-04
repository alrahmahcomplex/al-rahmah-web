import { describe, expect, it } from "vitest"

import { askedWhen, givablePermissions, requestAdds } from "@/app/staff/roles/access-requests"
import type { Permission } from "@/lib/permissions"

// Staff and roles' side of access requests (#619).

describe("givablePermissions", () => {
  const shown = ["leads.view", "leads.create", "leads.import", "visits.record", "payments.view", "reports.view"] as const

  const BOTH = ["school.primary", "school.secondary"] as const

  it("gives the Super Admin every box", () => {
    expect(givablePermissions([...shown], { superAdmin: true, permissions: [] }, [])).toEqual([...shown])
  })

  it("shows Delete records to the Super Admin alone, even to a manager whose role holds it (#648)", () => {
    const boxes = ["leads.view", "records.delete"] as Permission[]
    expect(givablePermissions(boxes, { superAdmin: true, permissions: [] }, [])).toEqual(boxes)
    const head = { superAdmin: false, permissions: ["leads.view", "records.delete", ...BOTH] as Permission[] }
    expect(givablePermissions(boxes, head, [])).toEqual(["leads.view"])
    expect(givablePermissions(boxes, head, ["records.delete"])).toEqual(["leads.view"])
  })

  it("gives someone who manages a role only what their own role holds", () => {
    expect(
      givablePermissions([...shown], { superAdmin: false, permissions: ["leads.view", "reports.view", "audit.view", ...BOTH] }, []),
    ).toEqual(["leads.view", "reports.view"])
  })

  it("leaves out a box that would select one their role doesn't hold", () => {
    // Record campus visits selects View school-fee payments with it.
    expect(givablePermissions([...shown], { superAdmin: false, permissions: ["visits.record", "leads.view", ...BOTH] }, [])).toEqual([
      "leads.view",
    ])
    expect(
      givablePermissions(
        [...shown],
        { superAdmin: false, permissions: ["visits.record", "payments.view", "leads.import", "leads.create", ...BOTH] },
        [],
      ),
    ).toEqual(["leads.create", "leads.import", "visits.record", "payments.view"])
  })

  it("leaves out a box that would clear one their role doesn't hold", () => {
    const head = { superAdmin: false, permissions: ["leads.view", "school.primary", "school.secondary"] as Permission[] }
    // Clearing View applicants clears Export students, which needs it.
    expect(givablePermissions([...shown], head, ["leads.view", "leads.export", "school.primary"])).toEqual([])
    expect(givablePermissions([...shown], head, ["leads.view", "school.primary"])).toEqual(["leads.view"])
  })

  it("gives a head of one school that school's box and not the other's, to a role with no school too", () => {
    const head = { superAdmin: false, permissions: ["leads.view", "payments.view", "school.primary"] as Permission[] }
    const boxes = ["school.primary", "school.secondary", "payments.view", "visits.record"] as Permission[]
    expect(givablePermissions(boxes, head, [])).toEqual(["school.primary", "payments.view"])
    expect(givablePermissions(boxes, head, ["school.secondary"])).toEqual(["school.primary", "payments.view"])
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

  it("offers nothing the reader can't give", () => {
    expect(requestAdds(["school.primary", "reports.view"], [], ["leads.view"])).toEqual({ adds: [], selected: false })
  })

  it("offers a school the reader holds", () => {
    expect(requestAdds(["school.primary", "school.secondary"], ["leads.view"], ["school.primary"])).toEqual({
      adds: ["school.primary"],
      selected: false,
    })
  })

  it("says so once every permission asked for is selected", () => {
    expect(requestAdds(["reports.view"], ["leads.view", "reports.view"], ["reports.view"])).toEqual({ adds: [], selected: true })
  })
})
