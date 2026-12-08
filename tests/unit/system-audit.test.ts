import { describe, expect, it } from "vitest"

import { auditChanges } from "@/lib/services/system-audit"

describe("auditChanges", () => {
  it("lists an update's changed fields from old to new", () => {
    expect(auditChanges({ action: "update", oldValues: { status: "Applied" }, newValues: { status: "Visited" } })).toEqual([
      { field: "status", from: "Applied", to: "Visited" },
    ])
  })

  it("lists an insert's or an action's values with no earlier value", () => {
    expect(auditChanges({ action: "invite_sent", oldValues: null, newValues: { email: "a@example.test", count: 2 } })).toEqual([
      { field: "email", from: null, to: "a@example.test" },
      { field: "count", from: null, to: "2" },
    ])
  })
})
