import { describe, expect, it } from "vitest"

import {
  FEE_ANNOUNCEMENT_TEMPLATE,
  FEE_ANNOUNCEMENT_TEMPLATE_ID,
  renderFeeAnnouncement,
  renderSiblingProof,
} from "@/lib/activity-messages"

// The two messages the Activity log sends, as the owner approved them on
// 2026-12-02 (prototype HVYEGfBB17CBXUgsa3Byps v2).

const INPUT = {
  parentName: "JUMA SAID",
  relationship: "Father" as const,
  studentName: "AMANI JUMA SAID",
  siblingName: "ALI JUMA SAID",
  admissionNumber: "ADMSN-12345",
  className: "STD 3",
}

describe("asking the parents for proof (#432)", () => {

  it("gives the primary school's number for a primary class and the secondary school's for a FORM class", () => {
    expect(renderSiblingProof(INPUT).schoolPhone).toBe("+255 677 330 099")
    const secondary = renderSiblingProof({ ...INPUT, className: "FORM 2" })
    expect(secondary.schoolPhone).toBe("+255 677 990 033")
    expect(secondary.whatsapp.text).toContain("+255 677 990 033")
    expect(secondary.sms.text).toContain("Simu: +255 677 990 033.")
  })

  it("fills the SMS and counts its parts", () => {
    const { sms } = renderSiblingProof(INPUT)
    expect(sms.templateId).toBe("sms_sibling_proof_v1")
    expect(sms.text).toMatch(/^Assalaam Alaykum Bw\. JUMA SAID\. Ili kukamilisha ombi la punguzo la ndugu \(10%\) la AMANI JUMA SAID,/)
    expect(sms.text).toContain("Namba ya Udahili: ADMSN-12345.")
    expect(sms.text).not.toMatch(/\{\w+\}/)
    expect(sms.segments).toBeGreaterThanOrEqual(2)
  })
})

describe("announcing a paid school fee (#433)", () => {
  it("has no emojis, and names the child and the class, never the amount", () => {
    expect(FEE_ANNOUNCEMENT_TEMPLATE_ID).toBe("fee_announcement_v1")
    expect(FEE_ANNOUNCEMENT_TEMPLATE).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(renderFeeAnnouncement({ studentName: "SALMA JUMA MRISHO", className: "FORM 1" })).toBe(`Assalaam Alaykum wazazi na walezi wapendwa,

*Hongera na Karibu SALMA JUMA MRISHO!*

Tuna furaha kuwajulisha kwamba ada ya shule ya *SALMA JUMA MRISHO* (*FORM 1*) imelipwa. Tunamkaribisha Salma kwa mikono miwili katika familia ya Al-Rahmah Schools!

Asanteni kwa kuichagua na kuiamini Al-Rahmah Schools.

AL-RAHMAH SCHOOLS
Always The Best`)
  })
})
