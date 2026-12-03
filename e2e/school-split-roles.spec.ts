import { expect, test } from "./staff-test"

import { asSystem, createThrowawayStaff, signedIn } from "../tests/support/db"
import { signInOnce } from "./log-in"

// The school split switched on (part 7, #622; prototype v6): a head of the
// primary school answers a request for that school on Staff and roles, and
// sees no box for the other school.

test("a head of the primary school adds that school from the request card, and has no secondary box", async ({ page }) => {
  const head = await createThrowawayStaff(["leads.view", "school.primary"])
  const asker = await createThrowawayStaff(["follow_ups.record"])
  await asSystem((sql) =>
    sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [head.roleId, asker.roleId]),
  )
  const asked = await (await signedIn(asker)).rpc("request_access", { page: "applicants", needs: ["school.primary"] })
  expect(asked.error).toBeNull()

  await signInOnce(page, head.email, head.password)
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto(`/staff/roles?role=${asker.roleId}`)
  await expect(page.getByRole("heading", { name: asker.roleName, level: 2 })).toBeVisible()

  const schools = page.getByRole("group", { name: "Which school’s data" })
  await expect(schools.getByText("This role can’t see any school’s data.")).toBeVisible()
  await expect(schools.getByRole("checkbox")).toHaveCount(1)
  await expect(schools.getByRole("checkbox", { name: "Access primary school data" })).not.toBeChecked()
  await expect(page.getByRole("checkbox", { name: "Access secondary school data" })).toHaveCount(0)

  const card = page.getByRole("region", { name: "Access request" })
  await expect(card.getByText(`${asker.name} asks for access`)).toBeVisible()
  await card.getByRole("button", { name: "Add “Access primary school data”" }).click()
  await expect(schools.getByRole("checkbox", { name: "Access primary school data" })).toBeChecked()
  await page.getByRole("region", { name: "Unsaved changes" }).getByRole("button", { name: "Save changes" }).click()

  await expect(page.getByTestId("role-outcome")).toContainText(`Saved 1 change to ${asker.roleName}.`)
  await expect(page.getByTestId("role-outcome")).toContainText("Can now: Access primary school data.")
  await expect(page.getByTestId("role-outcome")).toContainText(`${asker.name} can see it now.`)
  const { rows } = await asSystem((sql) =>
    sql.query<{ permissions: string[] }>("select permissions from public.roles where id = $1", [asker.roleId]),
  )
  expect(rows[0].permissions).toEqual(["follow_ups.record", "leads.view", "school.primary"])
})
