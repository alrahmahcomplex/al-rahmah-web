import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { MANAGER, SUPER_ADMIN, type FixtureStaff } from "../tests/support/fixtures"
import { logIn } from "./log-in"

// The Super Admin (#237): signs in, reads the system audit, and administers
// staff on a Roles tab that never lists their own role. The seeded Manager
// sees no history page and no trace of the Super Admin.

async function signIn(page: Page, person: FixtureStaff) {
  await logIn(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

test("the seeded Manager sees no history, no Audit and no Super Admin anywhere", async ({ page }) => {
  await signIn(page, MANAGER)

  const nav = page.getByRole("navigation", { name: "Staff" })
  await expect(nav.getByRole("link", { name: "Staff and roles" })).toBeVisible()
  await expect(nav.getByRole("link", { name: "Audit" })).toHaveCount(0)

  await page.goto("/staff/audit")
  await expect(page.getByRole("heading", { name: "Not available to your role" })).toBeVisible()

  await page.goto("/staff/roles")
  await expect(page.getByRole("heading", { name: "Staff and roles", level: 1 })).toBeVisible()
  await expect(page.getByRole("button", { name: "History" })).toHaveCount(0)
  await expect(page.getByText("Super Admin", { exact: true })).toHaveCount(0)
  // The holder carries the school's own name, which the sidebar shows as the brand.
  await expect(page.getByRole("main").getByText(SUPER_ADMIN.name)).toHaveCount(0)
  await expect(page.getByText(SUPER_ADMIN.email)).toHaveCount(0)
  await expect(page.getByRole("checkbox", { name: "See the full audit history" })).toHaveCount(0)

  // The invite's role choices leave it out too.
  const roleChoices = await page.locator("select option, [role=option]").allTextContents()
  expect(roleChoices.map((choice) => choice.trim())).not.toContain("Super Admin")
})
