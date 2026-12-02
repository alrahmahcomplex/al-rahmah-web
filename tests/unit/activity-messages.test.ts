import { describe, expect, it } from "vitest"

import {
  FEE_ANNOUNCEMENT_TEMPLATE,
  FEE_ANNOUNCEMENT_TEMPLATE_ID,
  greetingName,
  renderFeeAnnouncement,
  renderSiblingProof,
  SIBLING_PROOF_TEMPLATES,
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
  it("greets a father as Bw. and a mother as Bi., anyone else by name", () => {
    expect(greetingName("JUMA SAID", "Father")).toBe("Bw. JUMA SAID")
    expect(greetingName("MWANAISHA ALI", "Mother")).toBe("Bi. MWANAISHA ALI")
    expect(greetingName(" HALIMA\nOMARI ", "Guardian")).toBe("HALIMA OMARI")
  })

  it("gives the primary school's number for a primary class and the secondary school's for a FORM class", () => {
    expect(renderSiblingProof(INPUT).schoolPhone).toBe("+255 677 330 099")
    const secondary = renderSiblingProof({ ...INPUT, className: "FORM 2" })
    expect(secondary.schoolPhone).toBe("+255 677 990 033")
    expect(secondary.whatsapp.text).toContain("+255 677 990 033")
    expect(secondary.sms.text).toContain("Simu: +255 677 990 033.")
  })

  it("fills the approved WhatsApp text, naming the sibling when the request does", () => {
    const { whatsapp } = renderSiblingProof(INPUT)
    expect(whatsapp).toMatchObject({ templateId: "whatsapp_sibling_proof_v1", fits: true })
    expect(whatsapp.text).toBe(
      SIBLING_PROOF_TEMPLATES.whatsapp_sibling_proof_v1.replace("{parent_name}", "Bw. JUMA SAID")
        .replace("{student_name}", "AMANI JUMA SAID")
        .replace("{sibling_part}", " na ndugu yake *ALI JUMA SAID*")
        .replace("{admission_number}", "ADMSN-12345")
        .replace("{school_phone}", "+255 677 330 099"),
    )
    expect(renderSiblingProof({ ...INPUT, siblingName: null }).whatsapp.text).toContain("kwa *AMANI JUMA SAID* linasubiri")
  })

  it("fills the SMS and counts its parts", () => {
    const { sms } = renderSiblingProof(INPUT)
    expect(sms.templateId).toBe("sms_sibling_proof_v1")
    expect(sms.text).toMatch(/^Assalaam Alaykum Bw\. JUMA SAID\. Ili kukamilisha ombi la punguzo la ndugu \(10%\) la AMANI JUMA SAID,/)
    expect(sms.text).toContain("Namba ya Udahili: ADMSN-12345.")
    expect(sms.text).not.toMatch(/\{\w+\}/)
    expect(sms.segments).toBeGreaterThanOrEqual(2)
  })

  it("copies a $ or braces in a name as typed", () => {
    const { sms } = renderSiblingProof({ ...INPUT, parentName: "JUMA $& {student_name}", relationship: null })
    expect(sms.text).toContain("Assalaam Alaykum JUMA $& {student_name}.")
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
