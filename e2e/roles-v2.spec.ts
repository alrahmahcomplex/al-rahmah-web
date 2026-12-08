import { randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { roleTemplate } from "../lib/role-templates"
import { chooseOption } from "./kit-parts"
import { signInAsSuperAdmin } from "./super-admin"

const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`
const callout = (page: Page) => page.getByTestId("role-outcome")

function personRow(page: Page, name: string) {
  return page.getByRole("list", { name: /^People in / }).getByRole("listitem", { name, exact: true })
}

test("the Super Admin creates an Admissions Manager role from its template and invites a Manager into it", async ({ page }) => {
  // The seed already holds a role named Admissions Manager, so this one
  // takes a name of its own; the template is what matters.
  const name = unique("Admissions Manager")
  const invitee = { name: unique("Invited Manager"), email: `${randomUUID().slice(0, 8)}@example.test` }
  await signInAsSuperAdmin(page)
  await page.goto("/staff/roles")

  const rail = page.getByRole("navigation", { name: "Roles" })
  await chooseOption(rail.getByRole("combobox", { name: "Start from" }), "Admissions Manager")
  await expect(rail.getByLabel("Role name")).toHaveValue("Admissions Manager")
  await expect(rail).toContainText(roleTemplate("Admissions Manager")!.summary)
  await rail.getByLabel("Role name").fill(name)
  await rail.getByRole("button", { name: "Create" }).click()

  // The new role opens in the pane.
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible()
  // The template's permissions and managed set, as ordinary role data.
  await expect(page.getByRole("checkbox", { name: "Approve discounts" })).toBeChecked()
  await expect(page.getByRole("checkbox", { name: "Record payments and maintain fees" })).not.toBeChecked()
  // The seeded Admissions Staff already has its managing role, and a role
  // has only one (#615), so the new role doesn't take it.
  await expect(page.getByRole("checkbox", { name: "Admissions Staff", exact: true })).not.toBeChecked()
  await expect(page.getByRole("checkbox", { name: "Accountant", exact: true })).not.toBeChecked()

  await page.getByLabel("Full name").fill(invitee.name)
  await page.getByLabel("Email").fill(invitee.email)
  await page.getByRole("button", { name: "Send invite", exact: true }).click()

  await expect(callout(page)).toHaveText(`Invited ${invitee.name} to ${name}. The email is on its way to ${invitee.email}.`)
  await expect(personRow(page, invitee.name)).toContainText("Invited")
})
