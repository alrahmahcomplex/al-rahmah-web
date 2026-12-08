import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { chooseOption } from "./kit-parts"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead, getLead } from "@/lib/services/leads"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Correcting a lead on the lead screen, as staff do. Each test registers its
// own family, so the seeded leads other tests read stay as they are.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

function nineDigits() {
  return `7${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
}

// A family registered at the front desk: one child, or siblings on one contact.
async function family(children = 1) {
  const staff = await signedIn(ADMISSIONS)
  const suffix = randomUUID().slice(0, 6)
  const leads: { id: string; admissionNumber: string; name: string }[] = []
  let contactId: string | undefined
  for (let i = 0; i < children; i++) {
    const name = `${["Asha", "Bakari", "Chausiku"][i]} Edit ${suffix}`
    const created = await createLead(staff, {
      guardian: contactId
        ? { contactId }
        : { contact: { fullName: `Parent ${suffix}`, relationship: "Father", phone: `0${nineDigits()}` } },
      student: { fullName: name, className: "STD 3", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
      start: { kind: "walk-in", visitDate: today },
    })
    if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
    if (!contactId) {
      const lead = await getLead(staff, created.data.leadId)
      if (!lead.ok) throw new Error("setup failed")
      contactId = lead.data.contact!.id
    }
    leads.push({ id: created.data.leadId, admissionNumber: created.data.admissionNumber, name })
  }
  return leads
}

function detail(page: Page, section: "Student" | "Parent or guardian", term: string) {
  return page.getByRole("region", { name: section }).locator("dt", { hasText: term }).locator("xpath=following-sibling::dd[1]")
}

test.describe("correcting a lead", () => {
  test("Admissions Staff correct the class, and the lead screen shows it", async ({ page }) => {
    const [lead] = await family()
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${lead.id}`)

    await page.getByRole("button", { name: "Edit student" }).click()
    const form = page.getByRole("form", { name: "Edit student" })
    await expect(form.getByLabel("Class")).toHaveText("STD 3")
    await chooseOption(form.getByLabel("Class"), "STD 4")
    await form.getByRole("button", { name: "Save" }).click()

    await expect(page.getByRole("region", { name: "Student" }).getByRole("status")).toHaveText("Student details saved.")
    await expect(detail(page, "Student", "Class")).toHaveText("STD 4")
    // The Admission Number is never offered for editing, and stays.
    await expect(page.getByLabel("Admission Number")).toHaveText(lead.admissionNumber)

    await page.reload()
    await expect(detail(page, "Student", "Class")).toHaveText("STD 4")
  })
})
