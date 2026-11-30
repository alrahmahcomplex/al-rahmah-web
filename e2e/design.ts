import type { Page } from "@playwright/test"

import { DESIGN_COOKIE } from "../lib/design-site/cookie"
import { designToken } from "../lib/design-site/token"
import { E2E_PORT } from "./server"

// The design site in browser tests (design site, prototype v6). The test
// server reads DESIGN_SITE_PASSWORD from .env.local, which comes from
// .env.example, so the tests know it too.
export const DESIGN_PASSWORD = process.env.DESIGN_SITE_PASSWORD?.trim() || "sample-password"

/** Gives this browser the cookie a right password leaves, so the design pages open. */
export async function unlockDesign(page: Page, port: number = E2E_PORT) {
  await page.context().addCookies([{ name: DESIGN_COOKIE, value: designToken(DESIGN_PASSWORD), url: `http://localhost:${port}` }])
}

/**
 * Opens a design page (/design locally) in an unlocked browser, and waits until
 * the shell is live (hydrated), so a click on a card's control is never lost.
 */
export async function openDesign(page: Page, path = "/design") {
  await unlockDesign(page)
  await page.goto(path)
  await page.locator('[data-shell="new"][data-live]').waitFor()
}

/**
 * Opens one part's page (/design/parts/<id> locally), where the part's card is
 * drawn alone, and gives that card. `query` is the page's own "?tab=…".
 */
export async function openPart(page: Page, id: string, query = "") {
  await openDesign(page, `/design/parts/${id}${query}`)
  const card = page.locator(`main [id="${id}"]`)
  await card.waitFor()
  return card
}
