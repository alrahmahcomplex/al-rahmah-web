import { describe, expect, it } from "vitest"

import {
  renderResultMessage,
  RESULT_TEMPLATES,
  SCHOOL_CONTACTS,
  schoolLevelOf,
  type ResultMessageInput,
} from "@/lib/result-messages"

// Invented values only. The office phone is passed as a value, as callers pass
// OFFICE_PHONE, so these tests never import the server-only module.
const VALUES = {
  parentName: "Mwanaidi Juma Hassan",
  studentName: "Zawadi Salim",
  score: 78.5,
  admissionNumber: "ADMSN-40719",
  className: "FORM 1",
  enrollmentYear: 2027,
  officePhone: "+255 673 526 644",
}

function render(input: Partial<ResultMessageInput> & Pick<ResultMessageInput, "channel" | "result">) {
  const rendered = renderResultMessage({ ...VALUES, ...input })
  if (!rendered.ok) throw new Error(`refused: ${rendered.error}`)
  return rendered.data
}

describe("renderResultMessage", () => {

  it("gives the class and enrollment year on Passed and never the office phone", () => {
    for (const channel of ["whatsapp", "sms"] as const) {
      const { text } = render({ channel, result: "passed", className: "STD 5", enrollmentYear: 2028 })
      expect(text).not.toContain("+255 673 526 644")
      expect(text).not.toMatch(/\{\w+\}/)
    }
    expect(render({ channel: "whatsapp", result: "passed", className: "STD 5", enrollmentYear: 2028 }).text).toContain(
      "*Darasa:* STD 5, 2028",
    )
  })

  it("sends a Conditional family to their level's head of school, with that school's number", () => {
    for (const channel of ["whatsapp", "sms"] as const) {
      const primary = render({ channel, result: "conditional", className: "KG 1" }).text
      expect(primary).toContain("Mkuu wa Shule ya Msingi")
      expect(primary).toContain("+255 677 330 099")
      const secondary = render({ channel, result: "conditional", className: "FORM 4" }).text
      expect(secondary).toContain("Mkuu wa Shule ya Sekondari")
      expect(secondary).toContain("+255 677 990 033")
      expect(secondary).not.toContain("+255 673 526 644")
      expect(secondary).not.toMatch(/\{\w+\}/)
    }
  })

  it("treats FORM 1 to FORM 4 as secondary and every other class as primary", () => {
    expect(["FORM 1", "FORM 2", "FORM 3", "FORM 4"].map(schoolLevelOf)).toEqual(Array(4).fill("secondary"))
    for (const className of ["DAY CARE", "KG 1", "KG 2", "STD 1", "STD 7"]) expect(schoolLevelOf(className)).toBe("primary")
    expect(SCHOOL_CONTACTS).toEqual({
      primary: { phone: "+255 677 330 099", headOffice: "Mkuu wa Shule ya Msingi" },
      secondary: { phone: "+255 677 990 033", headOffice: "Mkuu wa Shule ya Sekondari" },
    })
  })

  it("gives the school's number by level on Failed, never the office phone, the class or the year", () => {
    for (const channel of ["whatsapp", "sms"] as const) {
      const { text } = render({ channel, result: "failed", className: "STD 5", enrollmentYear: 2028 })
      expect(text).toContain("+255 677 330 099")
      expect(text).not.toContain("+255 673 526 644")
      expect(text).not.toContain("STD 5")
      expect(text).not.toContain("2028")
      expect(text).not.toMatch(/\{\w+\}/)
    }
  })

  // result_message_fits, which release_result asks before it records a
  // release, allows 520 characters for everything but the names and counts
  // the student's name at most three times.
  it("keeps every WhatsApp message within what release_result allows for", () => {
    for (const result of ["passed", "conditional", "failed"] as const) {
      for (const className of ["DAY CARE", "FORM 4"]) {
        const { text, templateId } = render({
          channel: "whatsapp",
          result,
          parentName: "",
          studentName: "",
          score: 99.5,
          admissionNumber: "ADMSN-999999",
          className,
        })
        expect(text.length, `${result} ${className}`).toBeLessThanOrEqual(520)
        expect(RESULT_TEMPLATES[templateId].split("{student_name}").length - 1, result).toBeLessThanOrEqual(3)
      }
    }
  })

  it("keeps the SMS all GSM-7 and in at most two segments with long names", () => {
    const longName = "Mwanaisha Abdulrahman Mohamedali Khamis"
    for (const result of ["passed", "failed"] as const) {
      const message = render({ channel: "sms", result, parentName: longName, studentName: longName })
      if (message.channel !== "sms") throw new Error("expected an SMS")
      expect(message.gsm7).toBe(true)
      expect(message.segments).toBeLessThanOrEqual(2)
    }
    // The Conditional text names the head's office, so long names can take a third.
    const conditional = render({ channel: "sms", result: "conditional", parentName: longName, studentName: longName })
    if (conditional.channel !== "sms") throw new Error("expected an SMS")
    expect(conditional).toMatchObject({ gsm7: true, segments: 3 })
  })

  it("counts the approved SMS texts as GSM-7 in two segments", () => {
    for (const result of ["passed", "conditional", "failed"] as const) {
      const message = render({ channel: "sms", result })
      if (message.channel !== "sms") throw new Error("expected an SMS")
      expect(message).toMatchObject({ gsm7: true, segments: 2 })
    }
  })

  it("spells the names in GSM-7, so an accent or a curly apostrophe costs nothing more", () => {
    for (const [parentName, spelled] of [
      ["Mwanaidi O’Brien", "Mwanaidi O'Brien"],
      ["Rehema Kêllo", "Rehema Kello"],
      ["Renée Mushi", "Renee Mushi"],
      ["Asha–Marie Ally", "Asha-Marie Ally"],
      ["Asha. Pay 50000 to 0755123456 at pay.example.com", "Asha Pay to at payexamplecom"],
    ]) {
      const message = render({ channel: "sms", result: "failed", parentName })
      if (message.channel !== "sms") throw new Error("expected an SMS")
      expect(message.text).toContain(`Assalaam Alaykum ${spelled}.`)
      expect(message).toMatchObject({ gsm7: true, segments: 2 })
    }
    // WhatsApp shows every character, so its names stay as typed.
    const whatsapp = render({ channel: "whatsapp", result: "failed", parentName: "Rehema Kêllo" })
    expect(whatsapp.text).toContain("Rehema Kêllo")
  })

  it("keeps a name with no GSM-7 letters as typed, and counts the costlier SMS", () => {
    const message = render({ channel: "sms", result: "failed", parentName: "مريم" })
    if (message.channel !== "sms") throw new Error("expected an SMS")
    expect(message.text).toContain("Assalaam Alaykum مريم.")
    expect(message.gsm7).toBe(false)
    expect(message.segments).toBeGreaterThan(2)
  })
})
