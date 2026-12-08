import { expect, test } from "./staff-test"

import { asSystem, createThrowawayStaff } from "../tests/support/db"
import { ACCOUNTANT, DEACTIVATED } from "../tests/support/fixtures"
import { logIn, signOut } from "./log-in"

test.describe("signing in", () => {
  async function signIn(page: import("@playwright/test").Page, email: string, password: string) {
    await logIn(page, email, password)
  }

  test("tells a deactivated staff member their account is deactivated, even with the right password", async ({
    page,
  }) => {
    await signIn(page, DEACTIVATED.email, DEACTIVATED.password)

    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Akaunti yako ya mfanyakazi imezimwa. Mwombe anayesimamia akaunti yako aiwashe tena.",
    )
    await expect(page).toHaveURL(/\/auth$/)

    // No session was left behind.
    await page.goto("/staff")
    await expect(page).toHaveURL(/\/auth$/)
  })

  test("lets staff in, shows their name and role on the staff layout, and signs them out", async ({ page }) => {
    await signIn(page, ACCOUNTANT.email, ACCOUNTANT.password)

    await expect(page).toHaveURL(/\/staff$/)
    await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible()
    // Home is in the new shell (#323): the person pill in the top bar names them.
    await expect(page.getByRole("banner").getByRole("button", { name: `${ACCOUNTANT.name} ${ACCOUNTANT.roleName}` })).toBeVisible()

    await signOut(page)
    await page.goto("/staff")
    await expect(page).toHaveURL(/\/auth$/)
  })

  test("sends a signed-in staff member to sign-in on their next request after they are deactivated", async ({
    page,
  }) => {
    const person = await createThrowawayStaff(["leads.view"])
    await signIn(page, person.email, person.password)
    await expect(page).toHaveURL(/\/staff$/)

    await asSystem((sql) => sql.query("update public.staff_members set active = false where id = $1", [person.id]))

    await page.reload()
    await expect(page).toHaveURL(/\/auth\?error=deactivated$/)
    // The words say it; no reason code is printed (#497).
    await expect(page.locator("form").getByRole("alert")).toHaveText(/Akaunti yako ya mfanyakazi imezimwa|Your staff account is deactivated/)
    await expect(page.locator("form").getByRole("alert")).not.toContainText(/Msimbo|Code:/)
  })

  test("sends visitors with no session from staff and Discount code pages to sign-in", async ({ page }) => {
    await page.goto("/staff")
    await expect(page).toHaveURL(/\/auth$/)
    // The agents app pages mark sign-in for the note saying why (#497 state 5, #539).
    await page.goto("/discount-code/students")
    await expect(page).toHaveURL(/\/auth\?from=home$/)
  })
})
