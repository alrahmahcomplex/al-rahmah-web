import { describe, expect, it } from "vitest"
import { DECLINED_REASONS, declinedReasonsFor } from "@/lib/services/lead-closure"
import { PERMISSIONS } from "@/lib/permissions"

describe("declinedReasonsFor", () => {
  it("offers No seat available only to staff who may set the seats", () => {
    const staff = declinedReasonsFor(["leads.view", "leads.decline"])
    expect(staff).not.toContain("No seat available")
    expect(staff).toHaveLength(DECLINED_REASONS.length - 1)
    expect(declinedReasonsFor(["leads.decline", "academic_years.manage"])).toEqual([...DECLINED_REASONS])
    expect(declinedReasonsFor(PERMISSIONS)).toEqual([...DECLINED_REASONS])
  })
})
