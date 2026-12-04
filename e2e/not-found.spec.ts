import { type Page } from "@playwright/test"

import { expect, test } from "./staff-test"

import { MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// The staff 404's one button (#509): reached from a staff page in the same
// tab it says Go back and returns there; opened directly it says Go to Home.
// The public 404's cases are in public-not-found.spec.ts.

const UNKNOWN = "/staff/no-such-page"
const NOT_FOUND = "This page does not exist"

/** A move inside the app, as a Link makes it (Next.js keeps its router on window for debugging). */
async function moveInApp(page: Page, path: string) {
  await page.evaluate((to) => (window as unknown as { next: { router: { push: (href: string) => void } } }).next.router.push(to), path)
}

/** A full page load from this site, as a plain link makes it. */
async function followPlainLink(page: Page, path: string) {
  await page.evaluate((to) => {
    const link = document.createElement("a")
    link.href = to
    document.body.append(link)
    link.click()
  }, path)
}

test.beforeEach(async ({ page }) => {
  await signInOnce(page, MANAGER.email, MANAGER.password)
})

test("opened directly, the staff 404 goes to Home", async ({ page }) => {
  await page.goto(UNKNOWN)
  await expect(page.getByRole("heading", { level: 1, name: NOT_FOUND })).toBeVisible()
  await expect(page.getByText("The link may be wrong or out of date.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Go back" })).toHaveCount(0)
  await page.getByRole("link", { name: "Go to Home" }).click()
  await expect(page).toHaveURL(/\/staff$/)
})

test("reached from a staff page, the staff 404 goes back to it", async ({ page }) => {
  await page.goto("/staff/applicants")
  await expect(page.getByRole("heading", { level: 1, name: "Applicants" })).toBeVisible()
  await moveInApp(page, UNKNOWN)
  await expect(page.getByRole("heading", { level: 1, name: NOT_FOUND })).toBeVisible()
  await expect(page.getByRole("link", { name: "Go to Home" })).toHaveCount(0)
  await page.getByRole("button", { name: "Go back" }).click()
  await expect(page).toHaveURL(/\/staff\/applicants$/)
  await expect(page.getByRole("heading", { level: 1, name: "Applicants" })).toBeVisible()
})

test("a reload keeps Go back, and a full load from a staff page counts as coming from it", async ({ page }) => {
  await page.goto("/staff")
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible()
  await followPlainLink(page, UNKNOWN)
  await expect(page.getByRole("button", { name: "Go back" })).toBeVisible()
  await page.reload()
  await expect(page.getByRole("heading", { level: 1, name: NOT_FOUND })).toBeVisible()
  await page.getByRole("button", { name: "Go back" }).click()
  await expect(page).toHaveURL(/\/staff$/)
})

test("reached from the public site, the staff 404 counts as opened directly", async ({ page }) => {
  for (const move of [moveInApp, followPlainLink]) {
    await page.goto("/")
    await expect(page.getByRole("heading", { level: 1, name: "Al-Rahmah Complex" })).toBeVisible()
    await move(page, UNKNOWN)
    await expect(page.getByRole("heading", { level: 1, name: NOT_FOUND })).toBeVisible()
    await expect(page.getByRole("link", { name: "Go to Home" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Go back" })).toHaveCount(0)
  }
})
