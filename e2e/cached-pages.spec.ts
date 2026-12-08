import { expect, test } from "@playwright/test"

// The public pages served from one prerendered copy per language state (#286,
// ADR 0006): the `lang` cookie picks the copy, the copies hold nothing that
// belongs to one visitor, and the session pages stay per request.

const CACHED = ["/apply"] as const

// What each page says in its first HTML in Swahili and in English.
const WORDS: Record<(typeof CACHED)[number], { sw: string; en: string }> = {
  "/apply": { sw: "Mwanafunzi anaitwa nani?", en: "What is the student&#x27;s name?" },
}

test.describe("pages served from a prerendered copy", () => {
  for (const path of CACHED) {
    test(`${path}: the lang cookie picks the copy, an unknown value is Swahili`, async ({ request }) => {
      const words = WORDS[path]
      for (const [cookie, lang] of [
        [undefined, "sw"],
        ["lang=en", "en"],
        ["lang=sw", "sw"],
        ["lang=fr", "sw"],
        ["lang=english", "sw"],
        // Empty still counts as a cookie (#292).
        ["lang=", "sw"],
        ["a=1; lang=", "sw"],
      ] as const) {
        const response = await request.get(path, { headers: cookie ? { cookie } : {} })
        expect(response.status(), `${path} with ${cookie ?? "no cookie"}`).toBe(200)
        const html = await response.text()
        expect(html, `${path} with ${cookie ?? "no cookie"}`).toMatch(new RegExp(`<main[^>]* lang="${lang}"`))
        expect(html).toContain(words[lang])
        expect(html).not.toContain(words[lang === "sw" ? "en" : "sw"])
        // Built ahead of time, so the CDN may keep it.
        expect(response.headers()["cache-control"]).not.toMatch(/private|no-store/)
      }
    })
  }

  test("the copy of /apply opened from a Referral link holds no Discount code", async ({ request }) => {
    for (const cookie of [undefined, "lang=en", "lang=sw"]) {
      const response = await request.get("/apply?ref=BJN-402", {
        headers: { cookie: [cookie, "discount_code=ZERO26"].filter(Boolean).join("; ") },
      })
      const html = await response.text()
      expect(html).toMatch(/<main[^>]* lang="/)
      expect(html).not.toContain("BJN-402")
      expect(html).not.toContain("ZERO26")
    }
  })

  test("the session pages still answer private, no-store", async ({ request }) => {
    for (const path of ["/auth", "/auth/reset-password", "/discount-code"]) {
      const response = await request.get(path, { maxRedirects: 0 })
      expect(response.headers()["cache-control"], path).toMatch(/no-store/)
    }
  })
})
