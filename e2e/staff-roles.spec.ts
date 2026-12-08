import { randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { asSystem, inRolledBackTransaction } from "../tests/support/db"
import { ACCOUNTANT, MANAGER, SUPER_ADMIN, type FixtureStaff } from "../tests/support/fixtures"
import { openStaffHistoryAsSuperAdmin } from "./super-admin"
import { signInOnce } from "./log-in"

// The Staff and roles screen (#241): the Super Admin shapes every role and
// manages everyone; the seeded Manager manages the Admissions Staff and gives
// it what their own role holds (#619). Tests that change someone change a throwaway staff member of
// their own, so parallel tests and the seeded fixtures never collide.

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

async function roleId(name: string) {
  const { rows } = await inRolledBackTransaction((sql) =>
    sql.query<{ id: string }>("select id from public.roles where name = $1", [name]),
  )
  return rows[0].id
}

const callout = (page: Page) => page.getByTestId("role-outcome")

test.describe("who can open Staff and roles", () => {

  test("a role that manages nobody sees no link and gets the forbidden page at its URL", async ({ page }) => {
    await signIn(page, ACCOUNTANT)
    await expect(page.getByRole("link", { name: "Staff and roles" })).toHaveCount(0)

    await page.goto("/staff/roles")

    await expect(page.getByRole("heading", { name: "Not available to your role" })).toBeVisible()
    await expect(page.getByRole("navigation", { name: "Roles" })).toHaveCount(0)
  })
})

test.describe("the rail and pane", () => {

  test("the Manager opens on the Admissions Staff, gives it only what their role holds, and sees no other role", async ({ page }) => {
    await signIn(page, MANAGER)
    await page.goto("/staff/roles")

    await expect(page.getByRole("heading", { name: "Admissions Staff", level: 2 })).toBeVisible()
    await expect(page.getByText("You manage the staff in this role. Only the Super Admin changes what it can do.")).toHaveCount(0)
    await expect(page.getByRole("list", { name: "People in Admissions Staff" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Send invite", exact: true })).toBeEnabled()
    await expect(page.getByRole("checkbox", { name: "Approve reopening requests", exact: true })).toBeEnabled()
    await expect(page.getByRole("checkbox", { name: "Record payments and maintain fees", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Rename" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: /Retire role|Reactivate role/ })).toHaveCount(0)
    await expect(page.getByRole("navigation", { name: "Roles" }).getByRole("form", { name: "New role" })).toHaveCount(0)

    // Their own role and a role they don't manage open the Admissions Staff
    // instead, and show nothing of their own.
    for (const name of ["Admissions Manager", "Accountant"]) {
      await page.goto(`/staff/roles?role=${await roleId(name)}`)
      await expect(page.getByRole("heading", { name: "Admissions Staff", level: 2 })).toBeVisible()
      await expect(page.getByRole("heading", { name, level: 2 })).toHaveCount(0)
      await expect(page.getByRole("list", { name: `What ${name} can do` })).toHaveCount(0)
      await expect(page.getByRole("list", { name: `People in ${name}` })).toHaveCount(0)
    }
    await expect(page.getByText(ACCOUNTANT.email)).toHaveCount(0)
  })
})

test.describe("shaping roles, the Super Admin's alone", () => {
  const uniqueName = (prefix: string) => `${prefix} ${randomUUID().slice(0, 8)}`

  // A role nobody holds, made by the system.
  async function systemRole(name = uniqueName("Role")) {
    const { rows } = await asSystem((sql) =>
      sql.query<{ id: string }>("insert into public.roles (name) values ($1) returning id", [name]),
    )
    return { id: rows[0].id, name }
  }

  test("a role's managed set joins the same Save as its permissions, in one History entry", async ({ page }) => {
    const role = await systemRole()
    // A role of its own to manage: a role has one managing role (#615), so
    // a retry must not meet the first attempt's pair on a seeded role.
    const managed = await systemRole()
    await signIn(page, SUPER_ADMIN)
    await page.goto(`/staff/roles?role=${role.id}`)

    const accountants = page.getByRole("checkbox", { name: managed.name, exact: true })
    await accountants.click()
    await page.getByRole("checkbox", { name: "Decline applicants" }).click()
    const bar = page.getByRole("region", { name: "Unsaved changes" })
    await expect(bar).toContainText("2 changes not saved")
    await bar.getByRole("button", { name: "Save changes" }).click()
    await expect(callout(page)).toContainText(`Saved 2 changes to ${role.name}.`)
    await expect(callout(page)).toContainText(`Now manages the staff in: ${managed.name}.`)
    await expect(accountants).toBeChecked()

    await openStaffHistoryAsSuperAdmin(page)
    const change = page
      .getByRole("list", { name: "History" })
      .getByRole("listitem")
      .filter({ hasText: `changed the role ${role.name}` })
    await expect(change).toHaveCount(1)
    await expect(change).toContainText("permissions: added Decline applicants")
    await expect(change).toContainText(`manages the staff in: added ${managed.name}`)
  })
})
