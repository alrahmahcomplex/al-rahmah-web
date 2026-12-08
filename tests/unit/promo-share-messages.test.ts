import { describe, expect, it } from "vitest"

import { shareMessage } from "@/app/staff/promo-codes/share-messages"

// The messages staff send parents with a Promo code (approved 28 Nov 2026).
// The one-parent message is the owner's own wording; these keep it exact.

const LINK = "https://alrahmahcomplex.or.tz/apply?ref=AS-135"
const CODE = { code: "AS-135", link: LINK, amount: 20_000 }

describe("a Promo code's share messages", () => {

  it("give each message the code, the link at the end, and the fee the code leaves", () => {
    for (const kind of ["parent", "group", "short"] as const)
      for (const language of ["en", "sw"] as const) {
        const message = shareMessage({ ...CODE, amount: 15_000, kind, language, endsOn: null })
        expect(message, `${kind} ${language}`).toContain("AS-135")
        expect(message, `${kind} ${language}`).toContain("35,000/=")
        expect(message.endsWith(LINK), `${kind} ${language}`).toBe(true)
      }
  })
})
