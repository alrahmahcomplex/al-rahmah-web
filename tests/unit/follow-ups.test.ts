import { describe, expect, test } from "vitest"
import {
  formatContactTime,
  fromTanzaniaLocal,
  tanzaniaNowLocal,
} from "@/app/staff/applicants/[id]/follow-up-record-format"

describe("recording a contact", () => {

  test("reads and writes contact times in Tanzania time", () => {
    // 20:59 UTC is 23:59 in Dar es Salaam; 21:00 UTC is already the next day.
    expect(tanzaniaNowLocal(new Date("2026-03-01T20:59:30Z"))).toBe("2026-03-01T23:59")
    expect(tanzaniaNowLocal(new Date("2026-03-01T21:00:00Z"))).toBe("2026-03-02T00:00")
    expect(fromTanzaniaLocal("2026-03-02T00:00")).toBe("2026-03-01T21:00:00.000Z")
    for (const bad of ["", "2026-03-02", "2026-13-40T99:99", "tomorrow"]) expect(fromTanzaniaLocal(bad), bad).toBeNull()
    expect(formatContactTime("2026-10-03T11:30:00Z")).toBe("3 Oct 2026, 14:30")
  })
})
