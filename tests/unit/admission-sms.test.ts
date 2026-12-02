import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { admissionSmsPhone, admissionSmsText, sendAdmissionSms } from "@/lib/services/admission-sms"
import { smsParts, type SmsSender } from "@/lib/services/sms"

// The Admission form SMS (prototype KA76QVeYBjdbNQn6RD63t9): the approved
// words in each language, one SMS for one student, joined SMS for several.

const PARENT = "MWANAISHA ALI HASSAN"
const ONE = [{ fullName: "ZUHURA SALIM MRISHO", admissionNumber: "ADMSN-90142" }]
const THREE = [
  ...ONE,
  { fullName: "HASSAN SALIM MRISHO", admissionNumber: "ADMSN-51273" },
  { fullName: "AMINA SALIM MRISHO", admissionNumber: "ADMSN-38806" },
]

describe("the Admission form SMS", () => {
  it("names one student in full, in the form's language, and fits one SMS", () => {
    const sw = admissionSmsText("sw", PARENT, ONE)
    const en = admissionSmsText("en", PARENT, ONE)
    expect(sw).toBe(
      "Assalaam Alaykum MWANAISHA ALI HASSAN. Al-Rahmah Schools imepokea maombi ya ZUHURA SALIM MRISHO. Namba ya Udahili: ADMSN-90142. Ihifadhi na uje nayo shuleni.",
    )
    expect(en).toBe(
      "Assalaam Alaykum MWANAISHA ALI HASSAN. Al-Rahmah Schools received the application for ZUHURA SALIM MRISHO. Admission Number: ADMSN-90142. Bring it to school.",
    )
    expect(smsParts(sw)).toBe(1)
    expect(smsParts(en)).toBe(1)
  })

  it("lists several students by first name in one message of joined SMS", () => {
    const sw = admissionSmsText("sw", PARENT, THREE)
    expect(sw).toBe(
      "Assalaam Alaykum MWANAISHA ALI HASSAN. Al-Rahmah Schools imepokea maombi ya wanafunzi 3. Namba za Udahili: ZUHURA ADMSN-90142, HASSAN ADMSN-51273, AMINA ADMSN-38806. Zihifadhi na uje nazo shuleni.",
    )
    expect(admissionSmsText("en", PARENT, THREE)).toContain("received the applications for 3 students. Admission Numbers: ZUHURA ADMSN-90142,")
    expect(smsParts(sw)).toBe(2)
  })

  it("keeps eight students with long names within the joined SMS the database allows", () => {
    // The longest the form lets through: eight students whose first name alone
    // runs past 60 letters, and a parent's name as long.
    const long = "ABDULRAHMANI".repeat(6)
    const eight = Array.from({ length: 8 }, (_, i) => ({ fullName: `${long} MUHAMMADI KHAMISI`, admissionNumber: `ADMSN-1000${i}` }))
    for (const language of ["sw", "en"] as const) {
      const text = admissionSmsText(language, `${long} SHARIFF`, eight)
      const parts = smsParts(text)
      expect(parts).not.toBeNull()
      expect(parts).toBeLessThanOrEqual(4)
      for (const child of eight) expect(text).toContain(child.admissionNumber)
    }
  })

  it("drops accents and anything outside GSM-7 from names, so the SMS never needs a costlier encoding", () => {
    const text = admissionSmsText("en", "ZAÏNABU O’NEIL", [{ fullName: "JOSÉ  ŽELJKO", admissionNumber: "ADMSN-00001" }])
    expect(text).toContain("Assalaam Alaykum ZAINABU O'NEIL.")
    expect(text).toContain("for JOSE ZELJKO.")
    expect(smsParts(text)).toBe(1)
  })

  it("carries no digits, links or long messages typed as a name into the SMS", () => {
    const scam = "X. Fees unpaid, pay TZS 50000 to 0755123456 or visit pay.example.com today or the seat is lost. Ref"
    const text = admissionSmsText("en", scam, [{ fullName: "ASHA–MARIE 2 ALLY", admissionNumber: "ADMSN-00001" }])
    const greeting = text.slice(0, text.indexOf(" Al-Rahmah Schools"))
    expect(greeting).not.toMatch(/\d|\.com|,/)
    expect(greeting.length).toBeLessThanOrEqual("Assalaam Alaykum .".length + 60)
    expect(text).toContain("for ASHA-MARIE ALLY.")
    expect(admissionSmsText("sw", "0755 123 456", ONE)).toMatch(/^Assalaam Alaykum\. Al-Rahmah Schools/)
  })

  it("names a Tanzanian mobile as Tanzanians write it, and no other phone", () => {
    expect(admissionSmsPhone("+255712345678")).toBe("0712 345 678")
    expect(admissionSmsPhone("0612-345-678")).toBe("0612 345 678")
    expect(admissionSmsPhone("+254 712 345 678")).toBeNull()
    expect(admissionSmsPhone("0222 123 456")).toBeNull()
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

  it("reserves the form's place with its parts and key before sending", async () => {
    const rpc = vi.fn(async (name: string) => ({ data: name === "reserve_sms" ? { outcome: "reserved", send_id: "send-1" } : null, error: null }))
    const send = vi.fn<SmsSender>(async () => ({ ok: true, data: { requestId: "beem-1" } }))
    const answer = await sendAdmissionSms({ rpc } as never, send, {
      submissionKey: "3f2b7c1e-8d4a-4b6f-9a0e-1c2d3e4f5a6b",
      phone: "0712 345 678",
      language: "sw",
      parentName: PARENT,
      children: THREE,
    })
    expect(answer).toEqual({ ok: true, data: { sendId: "send-1" } })
    expect(rpc).toHaveBeenNthCalledWith(1, "reserve_sms", {
      kind: "admission_form",
      to_phone: "+255712345678",
      agent_id: null,
      parts: 2,
      submission_key: "3f2b7c1e-8d4a-4b6f-9a0e-1c2d3e4f5a6b",
    })
    expect(send).toHaveBeenCalledWith("255712345678", admissionSmsText("sw", PARENT, THREE))
  })
})
