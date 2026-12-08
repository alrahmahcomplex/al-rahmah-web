
import { afterEach, describe, expect, it, vi } from "vitest"

import { describeNotice, type NoticeRow } from "@/lib/services/staff-admin"

afterEach(() => {
  vi.restoreAllMocks()
})

// 25 September 2026, 10:00 in Dar es Salaam.
const AT = "2026-09-25T07:00:00.123456+00:00"

function row(overrides: Partial<NoticeRow>): NoticeRow {
  return {
    id: 1,
    created_at: AT,
    actor_kind: "staff",
    actor_name: "Amina Juma",
    old_role: null,
    new_role: null,
    active: null,
    ...overrides,
  }
}

describe("describeNotice", () => {

  it("dates the notice in East Africa Time, not the server's zone", () => {
    // 22:30 UTC on the 24th is already the 25th in Dar es Salaam.
    expect(describeNotice(row({ created_at: "2026-09-24T22:30:00+00:00", active: false }))).toBe(
      "Amina Juma deactivated your account on 25 September 2026.",
    )
  })
})
