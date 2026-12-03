import { randomInt } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { chooseOption } from "./kit-parts"

import { assignApplicant } from "@/lib/services/applicant-assignees"

import { asSystem, createThrowawayStaff, signedIn } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// The school split's screens (part 6b, #621; prototype v6): a family in both
// schools shows the viewer's students first and the other school's child by
// name and class only, and a class change into a school the viewer can't see
// asks first, then says who is no longer assigned.

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(26))).join("")
const mobile = () => `07${String(randomInt(10_000_000, 100_000_000))}`

type Family = { href: string; ids: string[]; names: string[] }

type Custodian = { person: number; relationship: string; relationship_description: null } | { person: number; father: true }
const MOTHER: Custodian = { person: 1, relationship: "Mother", relationship_description: null }

// By default three children on their mother: FORM 2 (secondary), STD 5 and KG 2 (primary).
async function registerFamily(
  classes = ["FORM 2", "STD 5", "KG 2"],
  custodians: Custodian[] = classes.map(() => MOTHER),
): Promise<Family> {
  const last = `M${letters(6)}`
  const first = classes.map((c) => `${c[0]}${letters(5)}`)
  const client = await signedIn(ADMISSIONS)
  const { data, error } = await client.rpc("register_students", {
    visited_on: new Date().toISOString().slice(0, 10),
    // The father is a second person only when a child is on him.
    people: [
      { first_name: "MWANAIDI", middle_name: "SALIM", last_name: last, phone: mobile(), whatsapp: null },
      ...(custodians.some((c) => c.person === 2) ? [{ first_name: "JUMA", middle_name: "SALIM", last_name: last, phone: mobile(), whatsapp: null }] : []),
    ],
    students: first.map((name, i) => ({
      first_name: name,
      father_first: "JUMA",
      father_middle: "SALIM",
      father_last: last,
      class_name: classes[i],
      enrollment_year: new Date().getFullYear() + 1,
      day_or_boarding: "Day",
      custodian: custodians[i],
      brought_by: null,
      previous_school: ["KG 2", "STD 1"].includes(classes[i]) ? null : { name: "EXAMPLE PRIMARY SCHOOL", type: "public", region: "Dar es Salaam" },
      sibling_of: i === 0 ? null : { student: 1 },
      not_a_sibling: false,
      sibling_father_full_name: null,
      name_answer: null,
      request_note: null,
      request_id: null,
    })),
  })
  if (error) throw new Error(`Could not register the family: ${error.message} ${error.details ?? ""}`)
  if (data.result !== "created") throw new Error(`The family was not registered: ${JSON.stringify(data)}`)
  const ids = (data.students as { lead_id: string }[]).map((s) => s.lead_id)
  return { href: `/staff/family?students=${ids.join(",")}`, ids, names: first.map((name) => `${name} JUMA ${last}`) }
}

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// A primary-school editor, and a primary-school assignee their role manages.
async function primaryDesk() {
  const editor = await createThrowawayStaff(["leads.view", "leads.edit", "leads.assign", "school.primary"])
  const assignee = await createThrowawayStaff(["leads.view", "school.primary"])
  await asSystem((sql) => sql.query("insert into public.role_managed_roles (role_id, managed_role_id) values ($1, $2)", [editor.roleId, assignee.roleId]))
  return { editor, assignee }
}

const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true })
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text })

test("a family in both schools lists the viewer's students first, and a move into the other school asks first", async ({ page }) => {
  const family = await registerFamily()
  const [form2, std5, kg2] = family.names
  const { editor } = await primaryDesk()
  await signIn(page, editor)
  await page.goto(family.href)

  // The viewer's two students come first; the FORM 2 child shows name and class only, last.
  const students = page.locator(".fam-stack").first().getByRole("region")
  await expect(students).toHaveCount(3)
  await expect(students.nth(0)).toHaveAccessibleName(std5)
  await expect(students.nth(1)).toHaveAccessibleName(kg2)
  await expect(students.nth(2)).toHaveAccessibleName(form2)
  await expect(card(page, form2)).toContainText("FORM 2")
  await expect(card(page, form2).getByRole("button")).toHaveCount(0)
  // Fees for the hidden child aren't counted, so no Total.
  await expect(page.getByText("Total", { exact: true })).toHaveCount(0)

  // FORM 1 is in the secondary school: the sheet asks, and Keep changes nothing.
  await card(page, std5).getByRole("button", { name: `Change the class of ${std5}` }).click()
  const sheet = page.getByRole("dialog", { name: "Choose a class" })
  await sheet.getByRole("tab", { name: "Secondary" }).click()
  await sheet.getByRole("button", { name: "FORM 1", exact: true }).click()
  const question = sheet.getByRole("alert")
  await expect(question).toHaveText(`FORM 1 is in the secondary school. You won’t see ${std5} after this.`)
  await sheet.getByRole("button", { name: "Keep STD 5" }).click()
  await expect(question).toHaveCount(0)

  await sheet.getByRole("button", { name: "FORM 1", exact: true }).click()
  await sheet.getByRole("button", { name: "Move to FORM 1" }).click()
  await expect(toast(page, `${std5} moved to FORM 1.`)).toBeVisible()
  // Now in the other school: name and class only.
  await expect(card(page, std5)).toContainText("FORM 1")
  await expect(card(page, std5).getByRole("button")).toHaveCount(0)
  await expect(card(page, kg2).getByRole("button", { name: `Change the class of ${kg2}` })).toBeVisible()
})

test("a family on two custodians shows no Total while a child in the other school is left out", async ({ page, browser }) => {
  // STD 3 on the mother, FORM 1 on the father: the father is no custodian of a child the viewer sees.
  const family = await registerFamily(["STD 3", "FORM 1"], [MOTHER, { person: 2, father: true }])
  const [std3, form1] = family.names
  const viewer = await createThrowawayStaff(["leads.view", "payments.view", "school.primary"])
  await signIn(page, viewer)
  await page.goto(family.href)

  await expect(card(page, std3)).toBeVisible()
  await expect(card(page, form1)).toHaveCount(0)
  const fees = page.getByRole("region", { name: "School fees this year" })
  await expect(fees).toContainText(std3)
  await expect(fees.getByText("Total", { exact: true })).toHaveCount(0)

  // Someone who sees both schools gets the Total.
  const both = await createThrowawayStaff(["leads.view", "payments.view"])
  const other = await (await browser.newContext()).newPage()
  await signIn(other, both)
  await other.goto(family.href)
  await expect(other.getByRole("region", { name: "School fees this year" }).getByText("Total", { exact: true })).toBeVisible()
})

test("a move on the record asks first, then goes to Applicants saying who is no longer assigned", async ({ page }) => {
  const family = await registerFamily()
  const std5 = family.names[1]
  const { editor, assignee } = await primaryDesk()
  const assigned = await assignApplicant(await signedIn(editor), family.ids[1], assignee.id)
  expect(assigned).toEqual({ ok: true, data: { changed: true } })

  await signIn(page, editor)
  await page.goto(`/staff/applicants/${family.ids[1]}`)
  await page.getByRole("button", { name: "Edit student" }).click()
  const form = page.getByRole("form", { name: "Edit student" })
  await chooseOption(form.getByLabel("Class"), "FORM 1")
  await form.getByRole("button", { name: "Save" }).click()
  await expect(form.getByRole("alert")).toHaveText(`FORM 1 is in the secondary school. You won’t see ${std5} after this.`)
  await form.getByRole("button", { name: "Move to FORM 1" }).click()

  await expect(page).toHaveURL(/\/staff\/applicants$/)
  await expect(toast(page, `${std5} moved to FORM 1. ${assignee.name} is no longer assigned.`)).toBeVisible()
})
