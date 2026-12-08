import { expect, test } from "@playwright/test"

import { E2E_PORT } from "./server"

test.describe("the landing page", () => {
  test("greets a first-time visitor in Swahili, with Apply, the office phone and Staff sign-in", async ({ page }) => {
    await page.goto("/")

    await expect(page.getByRole("main")).toHaveAttribute("lang", "sw")
    await expect(page.getByRole("img", { name: "Al-Rahmah Logo" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 1, name: "Al-Rahmah Complex" })).toBeVisible()
    await expect(page.getByText(/maadili ya Kiislamu/)).toBeVisible()
    await expect(page.getByRole("link", { name: "Omba sasa" })).toHaveAttribute("href", "/apply")
    await expect(page.getByRole("link", { name: "+255 673 526 644" })).toHaveAttribute("href", "tel:+255673526644")
    await expect(page.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/auth")
  })

  test("Apply now opens the Admission form", async ({ page, context }) => {
    await context.addCookies([{ name: "lang", value: "en", url: `http://localhost:${E2E_PORT}` }])
    await page.goto("/")
    await page.getByRole("link", { name: "Apply now" }).click()

    await expect(page).toHaveURL(/\/apply$/)
  })
})
