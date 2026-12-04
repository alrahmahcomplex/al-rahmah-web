import { describe, expect, test } from "vitest"

import { editedMessage, editRefusal } from "@/app/staff/agents/outcome"

// The words Edit agent shows (#668, prototype v8), each on its box.

describe("editRefusal", () => {
  test("puts each refusal on its box, in the prototype's words", () => {
    expect(editRefusal({ kind: "invalid", field: "code" })).toEqual({ message: "A code is 3 letters, a hyphen and 3 numbers.", field: "code" })
    expect(editRefusal({ kind: "phone-taken", phone: "+255712000118", holder: null })).toEqual({
      message: "0712 000 118 belongs to another agent.",
      field: "phone",
    })
    expect(editRefusal({ kind: "code-carried", students: 1 })).toEqual({ message: "1 applicant carries this code, so it stays.", field: "code" })
    expect(editRefusal({ kind: "code-carried", students: 3 })).toEqual({ message: "3 applicants carry this code, so it stays.", field: "code" })
    expect(editRefusal({ kind: "code-recreated" })).toEqual({ message: "This code is on an earlier record of this agent, so it stays.", field: "code" })
    expect(editRefusal({ kind: "code-taken", code: "SKO-041", holder: "SALUM KHAMIS OMARY" })).toEqual({
      message: "SKO-041 belongs to SALUM KHAMIS OMARY.",
      field: "code",
    })
    expect(editRefusal({ kind: "retired-code" })).toEqual({ message: "That code was used before and can’t be given again.", field: "code" })
    expect(editRefusal({ kind: "email-locked" })).toEqual({ message: "Only the agent can change this now.", field: "email" })
  })

  test("names no box for a refusal of the whole save", () => {
    expect(editRefusal({ kind: "no-change" })).toEqual({ message: "Nothing changed." })
    expect(editRefusal({ kind: "forbidden" }).field).toBeUndefined()
  })
})

test("editedMessage names the new code when the code changed", () => {
  expect(editedMessage({ changed: ["full_name"], agent: { code: "SHO-041" } })).toBe("Saved.")
  expect(editedMessage({ changed: ["full_name", "code"], agent: { code: "SKO-041" } })).toBe("Saved. New code SKO-041.")
})
