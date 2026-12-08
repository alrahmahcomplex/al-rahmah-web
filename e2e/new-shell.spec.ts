import { type Page } from "@playwright/test"

import { createThrowawayStaff } from "../tests/support/db"
import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { axeProblems } from "./axe"
import { logIn, signInOnce, signOut } from "./log-in"
import { expect, test } from "./staff-test"

async function open(page: Page, person: FixtureStaff, path: string) {
  await signInOnce(page, person.email, person.password)
  await page.goto(path)
  await expect(page.locator('[data-shell="new"][data-live]')).toBeVisible()
  // The page streams in after the shell; its heading means it is there.
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible()
}

test.describe("on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test("staff who decide no requests see no bell; the person pill opens the account menu", async ({ page }) => {
    await open(page, ADMISSIONS, "/staff")
    await expect(page.getByRole("banner").getByRole("button", { name: /^New requests/ })).toHaveCount(0)
    const me = page.getByRole("banner").getByRole("button", { name: `${ADMISSIONS.name} ${ADMISSIONS.roleName}` })
    await me.click()
    const account = page.getByRole("dialog", { name: ADMISSIONS.name })
    await expect(account).toHaveAccessibleDescription(ADMISSIONS.roleName)
    await expect(account.getByRole("button", { name: "Sign out" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(me).toBeFocused()
  })

  test("Sign out from the person pill ends the session", async ({ page }) => {
    const person = await createThrowawayStaff(["leads.view", "reopenings.approve"])
    await logIn(page, person.email, person.password)
    await page.waitForURL(/\/staff$/)
    await page.goto("/staff/reopenings")
    await signOut(page)
    await page.goto("/staff/reopenings")
    await expect(page).toHaveURL(/\/auth$/)
  })
})

for (const [label, size] of [
  ["1280px", { width: 1280, height: 900 }],
  ["390px", { width: 390, height: 844 }],
] as const) {
  test(`axe finds nothing but the accepted findings on Reopening requests, the bell and the account menu at ${label}`, { tag: "@nightly" }, async ({ page }) => {
    await page.setViewportSize(size)
    await open(page, MANAGER, "/staff/reopenings")
    expect(await axeProblems(page)).toEqual([])

    await page.getByRole("banner").getByRole("button", { name: /^New requests/ }).click()
    await expect(page.getByRole("dialog", { name: "New requests" }).getByRole("link").first()).toBeVisible()
    expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
    await page.keyboard.press("Escape")

    await page.getByRole("banner").getByRole("button", { name: `${MANAGER.name} ${MANAGER.roleName}` }).click()
    await expect(page.getByRole("dialog", { name: MANAGER.name })).toBeVisible()
    expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
    await page.keyboard.press("Escape")

    if (size.width === 390) {
      await page.getByRole("button", { name: "Open the menu" }).click()
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible()
      expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
    }
  })
}

test("a role that may approve discounts and sees no school gets a bell whose number matches its list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const person = await createThrowawayStaff(["discounts.approve"])
  await open(page, person, "/staff")
  const bell = page.getByRole("banner").getByRole("button", { name: /^New requests/ })
  const waiting = Number((await bell.getAttribute("aria-label"))!.match(/(\d+) waiting/)?.[1] ?? 0)
  await bell.click()
  const list = page.getByRole("dialog", { name: "New requests" })
  if (waiting === 0) await expect(list.getByText("Nothing is waiting.")).toBeVisible()
  else await expect(list.getByRole("link", { name: /^New discount request/ })).toHaveCount(waiting)
  await expect(list.getByRole("link", { name: /^New reopening request/ })).toHaveCount(0)
})
