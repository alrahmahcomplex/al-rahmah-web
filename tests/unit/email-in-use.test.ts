import { describe, expect, it } from "vitest"

import { emailTakenFrom } from "@/lib/email-in-use"

describe("an email already in use", () => {
  it("names only an agent holder, as the database sent them", () => {
    expect(emailTakenFrom(JSON.stringify({ email: "a@example.test", holder: "agent", name: "Neema", code: "NE-101" }), null)).toEqual({
      kind: "email-taken",
      email: "a@example.test",
      agent: { name: "Neema", code: "NE-101" },
    })
  })

  it("ignores a name sent with any holder but an agent", () => {
    expect(emailTakenFrom(JSON.stringify({ email: "a@example.test", holder: "staff", name: "Test Manager" }), null)).toEqual({
      kind: "email-taken",
      email: "a@example.test",
      agent: null,
    })
  })
})
