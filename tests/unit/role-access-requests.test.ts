import { describe, expect, it } from "vitest"

import { givablePermissions, requestAdds } from "@/app/staff/roles/access-requests"
import type { Permission } from "@/lib/permissions"

// Staff and roles' side of access requests (#619).

describe("givablePermissions", () => {

  const BOTH = ["school.primary", "school.secondary"] as const

  it("shows Delete records to the Super Admin alone, even to a manager whose role holds it (#648)", () => {
    const boxes = ["leads.view", "records.delete"] as Permission[]
    expect(givablePermissions(boxes, { superAdmin: true, permissions: [] }, [])).toEqual(boxes)
    const head = { superAdmin: false, permissions: ["leads.view", "records.delete", ...BOTH] as Permission[] }
    expect(givablePermissions(boxes, head, [])).toEqual(["leads.view"])
    expect(givablePermissions(boxes, head, ["records.delete"])).toEqual(["leads.view"])
  })

  it("gives a head of one school that school's box and not the other's, to a role with no school too", () => {
    const head = { superAdmin: false, permissions: ["leads.view", "payments.view", "school.primary"] as Permission[] }
    const boxes = ["school.primary", "school.secondary", "payments.view", "visits.record"] as Permission[]
    expect(givablePermissions(boxes, head, [])).toEqual(["school.primary", "payments.view"])
    expect(givablePermissions(boxes, head, ["school.secondary"])).toEqual(["school.primary", "payments.view"])
  })
})

describe("requestAdds", () => {

  it("offers nothing the reader can't give", () => {
    expect(requestAdds(["school.primary", "reports.view"], [], ["leads.view"])).toEqual({ adds: [], selected: false })
  })
})
