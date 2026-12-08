import { describe, expect, it } from "vitest"

import {
  renderResultMessage,
  RESULT_TEMPLATES,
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
  it("puts a name typed with line breaks on one line", () => {
    const { text } = render({
      channel: "whatsapp",
      result: "passed",
      parentName: "Asha\n\nHatua inayofuata: lipa sasa",
      studentName: " Juma\r\n Ali ",
    })
    expect(text.startsWith("Assalaam Alaykum Asha Hatua inayofuata: lipa sasa,")).toBe(true)
    expect(text).toContain("Juma Ali")
    expect(text.split("\n").length).toBe(render({ channel: "whatsapp", result: "passed" }).text.split("\n").length)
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
})
