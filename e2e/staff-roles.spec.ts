import { randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { createThrowawayStaff, inRolledBackTransaction } from "../tests/support/db"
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

function personRow(page: Page, name: string) {
  return page.getByRole("list", { name: /^People in / }).getByRole("listitem", { name, exact: true })
}

const callout = (page: Page) => page.getByTestId("role-outcome")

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

test.describe("changing staff members", () => {
  test("deactivating someone who manages staff asks first, naming the consequence", async ({ page }) => {
    const target = await createThrowawayStaff([], { onRole: await roleId("Admissions Manager") })
    await signIn(page, SUPER_ADMIN)
    await page.goto(`/staff/roles?role=${target.roleId}`)
    const row = personRow(page, target.name)

    await row.getByRole("button", { name: "Deactivate" }).click()
    const dialog = page.getByRole("dialog", { name: /\?$/ })
    await expect(dialog.getByRole("heading")).toHaveText(`Deactivate ${target.name}?`)
    await expect(dialog).toContainText("including managing staff")
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(row).toContainText("Active")

    await row.getByRole("button", { name: "Deactivate" }).click()
    await page.getByRole("dialog", { name: /\?$/ }).getByRole("button", { name: "Deactivate" }).click()

    await expect(callout(page)).toHaveText(`Deactivated ${target.name}.`)
    await expect(row).toContainText("Deactivated")

    await openStaffHistoryAsSuperAdmin(page)
    // Other tests write history at the same time, so find this change by name.
    const change = page
      .getByRole("list", { name: "History" })
      .getByRole("listitem")
      .filter({ hasText: `${SUPER_ADMIN.name} changed ${target.name}` })
      .filter({ hasText: "Deactivated" })
    // The arrow is drawn; a screen reader hears "changed to" (kit Change).
    await expect(change).toContainText(/status: Active\s*→\s*changed to\s*Deactivated/)
  })
})

test.describe("shaping roles, the Super Admin's alone", () => {
  const uniqueName = (prefix: string) => `${prefix} ${randomUUID().slice(0, 8)}`

  test("a blank role starts with nothing selected, and Save changes saves a selected permission", async ({ page }) => {
    const name = uniqueName("Front desk")
    await signIn(page, SUPER_ADMIN)
    await page.goto("/staff/roles")

    const rail = page.getByRole("navigation", { name: "Roles" })
    await rail.getByLabel("Role name").fill(name)
    await rail.getByRole("button", { name: "Add" }).click()

    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible()
    await expect(rail.getByRole("link", { name: new RegExp(name) })).toHaveAttribute("aria-current", "page")
    await expect(page.getByText("Select what this role can do, then press Save changes. Everyone in the role gets the change on their next click.")).toBeVisible()
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0)
    // Every role holds View applicants (#622), with no box; a new role has no school.
    await expect(page.getByRole("checkbox", { name: "View applicants and their history" })).toHaveCount(0)
    await expect(page.getByText("This role can’t see any school’s data.")).toBeVisible()

    await page.getByRole("checkbox", { name: "View reports" }).click()
    const bar = page.getByRole("region", { name: "Unsaved changes" })
    await expect(bar).toContainText("1 change not saved")
    await bar.getByRole("button", { name: "Save changes" }).click()

    await expect(callout(page)).toHaveText(`Saved 1 change to ${name}.Can now: View reports.`)
    await expect(bar).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole("checkbox", { name: "View reports" })).toBeChecked()

    await openStaffHistoryAsSuperAdmin(page)
    const change = page
      .getByRole("list", { name: "History" })
      .getByRole("listitem")
      .filter({ hasText: `changed the role ${name}` })
    await expect(change).toContainText("permissions: added View reports")
  })
})
