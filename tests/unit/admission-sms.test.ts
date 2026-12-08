import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionSmsText, sendAdmissionSms } from "@/lib/services/admission-sms"
import type { SmsSender } from "@/lib/services/sms"

// The Admission form SMS (prototype KA76QVeYBjdbNQn6RD63t9): the approved
// words in each language, one SMS for one student, joined SMS for several.

const PARENT = "MWANAISHA ALI HASSAN"
const ONE = [{ fullName: "ZUHURA SALIM MRISHO", admissionNumber: "ADMSN-90142" }]

describe("the Admission form SMS", () => {
  it("carries no digits, links or long messages typed as a name into the SMS", () => {
    const scam = "X. Fees unpaid, pay TZS 50000 to 0755123456 or visit pay.example.com today or the seat is lost. Ref"
    const text = admissionSmsText("en", scam, [{ fullName: "ASHA–MARIE 2 ALLY", admissionNumber: "ADMSN-00001" }])
    const greeting = text.slice(0, text.indexOf(" Al-Rahmah Schools"))
    expect(greeting).not.toMatch(/\d|\.com|,/)
    expect(greeting.length).toBeLessThanOrEqual("Assalaam Alaykum .".length + 60)
    expect(text).toContain("for ASHA-MARIE ALLY.")
    expect(admissionSmsText("sw", "0755 123 456", ONE)).toMatch(/^Assalaam Alaykum\. Al-Rahmah Schools/)
  })

  it("sends nothing to a phone that isn't a Tanzanian mobile", async () => {
    const send = vi.fn<SmsSender>()
    const rpc = vi.fn()
    const answer = await sendAdmissionSms({ rpc } as never, send, {
      submissionKey: "3f2b7c1e-8d4a-4b6f-9a0e-1c2d3e4f5a6b",
      phone: "+254 712 345 678",
      language: "sw",
      parentName: PARENT,
      children: ONE,
    })
    expect(answer).toEqual({ ok: false, error: { kind: "invalid" } })
    expect(rpc).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
})
