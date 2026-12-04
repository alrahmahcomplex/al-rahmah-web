import { expect, test, type Page } from "@playwright/test"

// The public 404's one button (#509): reached from a page of the site in the
// same tab it says Rudi nyuma · Go back and returns there; opened directly it
// says Rudi mwanzo · Home. Staff sign-in stays under the card.

const UNKNOWN = "/no-such-page"

async function moveInApp(page: Page, path: string) {
  await page.evaluate((to) => (window as unknown as { next: { router: { push: (href: string) => void } } }).next.router.push(to), path)
}

test("opened directly, the public 404 goes Home and keeps Staff sign-in", async ({ page }) => {
  const response = await page.goto(UNKNOWN)
  expect(response?.status()).toBe(404)
  await expect(page.getByRole("heading", { level: 1, name: "Ukurasa haupatikani" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/auth")
  await expect(page.getByRole("button", { name: /Go back/ })).toHaveCount(0)
  await page.getByRole("link", { name: /Rudi mwanzo/ }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("heading", { level: 1, name: "Al-Rahmah Complex" })).toBeVisible()
})

test("reached from a page of the site, the public 404 goes back to it", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1, name: "Al-Rahmah Complex" })).toBeVisible()
  await moveInApp(page, UNKNOWN)
  await expect(page.getByRole("heading", { level: 1, name: "Ukurasa haupatikani" })).toBeVisible()
  await expect(page.getByRole("link", { name: /Rudi mwanzo/ })).toHaveCount(0)
  await page.getByRole("button", { name: /Rudi nyuma/ }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("heading", { level: 1, name: "Al-Rahmah Complex" })).toBeVisible()
})
