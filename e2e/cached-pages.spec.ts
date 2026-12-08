import { expect, test } from "@playwright/test"

// The public pages served from one prerendered copy per language state (#286,
// ADR 0006): the `lang` cookie picks the copy, the copies hold nothing that
// belongs to one visitor, and the session pages stay per request.

const CACHED = ["/", "/apply", "/auth/forgot-password"] as const

// What each page says in its first HTML in Swahili and in English.
const WORDS: Record<(typeof CACHED)[number], { sw: string; en: string }> = {
  "/": { sw: "Omba sasa", en: "Apply now" },
  "/apply": { sw: "Mwanafunzi anaitwa nani?", en: "What is the student&#x27;s name?" },
  "/auth/forgot-password": { sw: "Umesahau nenosiri?", en: "Forgot your password?" },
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

  test("switching language on /apply keeps the form mounted, from a first visit on", async ({ page }) => {
    await page.goto("/apply")
    // The first-visit card: keep Swahili, which sets the cookie the copy wasn't built for.
    await page.getByRole("button", { name: "Endelea kwa Kiswahili" }).click()
    await expect(page.getByText("Karibu!")).toBeHidden({ timeout: 10_000 })

    const field = page.getByRole("textbox", { name: "Jina la mwanafunzi" })
    await field.fill("NEEMA")
    await field.evaluate((input) => (input.dataset.mark = "same"))

    for (const [lang, label, question, title] of [
      ["en", "English", "Student's name", "Admission Form · Al-Rahmah Complex"],
      ["sw", "Kiswahili", "Jina la mwanafunzi", "Fomu ya Udahili · Al-Rahmah Complex"],
    ] as const) {
      // The menu stays open after a switch.
      if (await page.locator(".gf-menu").isHidden()) await page.locator("button.gf-menubtn").click()
      await page.locator(".gf-menu").getByRole("button", { name: label }).click()
      await expect(page.getByRole("main")).toHaveAttribute("lang", lang)
      const input = page.getByRole("textbox", { name: question })
      await expect(input).toHaveValue("NEEMA")
      // The same element: React didn't remount the form.
      await expect(input).toHaveAttribute("data-mark", "same")
      await expect(page).toHaveTitle(title)
    }
  })

  test("the session pages still answer private, no-store", async ({ request }) => {
    for (const path of ["/auth", "/auth/reset-password", "/discount-code"]) {
      const response = await request.get(path, { maxRedirects: 0 })
      expect(response.headers()["cache-control"], path).toMatch(/no-store/)
    }
  })
})
