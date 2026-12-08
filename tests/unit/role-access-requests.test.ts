import { describe, expect, it } from "vitest"

import { givablePermissions } from "@/app/staff/roles/access-requests"
import type { Permission } from "@/lib/permissions"

// Staff and roles' side of access requests (#619).

describe("givablePermissions", () => {
  const shown = ["leads.view", "leads.create", "leads.import", "visits.record", "payments.view", "reports.view"] as const

  const BOTH = ["school.primary", "school.secondary"] as const

  it("shows Delete records to the Super Admin alone, even to a manager whose role holds it (#648)", () => {
    const boxes = ["leads.view", "records.delete"] as Permission[]
    expect(givablePermissions(boxes, { superAdmin: true, permissions: [] }, [])).toEqual(boxes)
    const head = { superAdmin: false, permissions: ["leads.view", "records.delete", ...BOTH] as Permission[] }
    expect(givablePermissions(boxes, head, [])).toEqual(["leads.view"])
    expect(givablePermissions(boxes, head, ["records.delete"])).toEqual(["leads.view"])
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
