import { describe, expect, test } from "vitest"

import { cardLines } from "@/app/discount-code/students/copy"
import type { AgentStudent } from "@/lib/services/agent-students"

const base: AgentStudent = {
  id: "1ead0000-0000-4000-8000-000000000001",
  name: "Amina Wangu",
  className: "STD 3",
  enrollmentYear: 2027,
  status: "Applied",
  notActive: false,
  lastChange: "2026-11-05",
  declinedReason: null,
  interviewRegistered: false,
  result: null,
}

describe("a student card", () => {

  test("shows the result and score once released", () => {
    const passed = { ...base, status: "Interviewed" as const, interviewRegistered: true, result: { outcome: "Passed" as const, score: 72.5 } }
    expect(cardLines(passed, "en")).toContain("Interview: Passed, score 72.5%")
    expect(cardLines(passed, "sw")).toContain("Usaili: Amefaulu, alama 72.5%")
    expect(cardLines(passed, "sw")).not.toContain("Matokeo bado hayajatoka")
  })
})
