import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead, getLead } from "@/lib/services/leads"

import { asSystem, secretClient, signedIn } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Settling an unconfirmed Family match on the lead screen, in the Parent or
// guardian card since the Family card went (#514), and the Family page
// leaving out a child whose match waits.

const thisYear = Number(tanzaniaToday().slice(0, 4))

// The seeded unconfirmed match: Upendo and Furaha Kinship came through the
// Admission form on one contact whose phone matched Khadija Kinship, the
// parent of Tumaini Kinship.
const SEEDED = {
  family: "c0c0c0c0-0000-4000-8000-000000000048",
  form: "c0c0c0c0-0000-4000-8000-000000000049",
  known: { id: "1ead0000-0000-4000-8000-000000000048", name: "Tumaini Kinship" },
  upendo: { id: "1ead0000-0000-4000-8000-000000000049", name: "Upendo Kinship", number: "ADMSN-90049" },
  furaha: { id: "1ead0000-0000-4000-8000-000000000050", name: "Furaha Kinship", number: "ADMSN-90050" },
}

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const parentCard = (page: Page) => page.getByRole("region", { name: "Parent or guardian", exact: true })
// One student's card on the Family page, by the whole name in any case.
const familyCard = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name}$`, "i") })

// A Family made at the front desk with one child, and a child the Admission
// form then sent with the same parent's number, of the test's own.
async function unconfirmedMatch() {
  const digits = `7${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
  const parent = `Parent ${randomUUID().slice(0, 6)}`
  const known = `Known ${randomUUID().slice(0, 6)}`
  const applied = `Applied ${randomUUID().slice(0, 6)}`
  const student = { className: "STD 2" as const, enrollmentYear: thisYear + 1, dayOrBoarding: "Day" as const }

  const desk = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: parent, relationship: "Father", phone: `0${digits}` } },
    student: { ...student, fullName: known },
    start: { kind: "walk-in", visitDate: tanzaniaToday() },
  })
  const form = await createLead(secretClient(), {
    guardian: { contact: { fullName: `${parent} Typed`, relationship: "Father", phone: `+255${digits}` } },
    student: { ...student, fullName: applied },
    start: { kind: "admission-form" },
  })
  if (!desk.ok || !form.ok) throw new Error("setup failed")
  return { phone: `0${digits}`, parent, known, applied, appliedId: form.data.leadId, knownId: desk.data.leadId }
}

test.describe("the seeded unconfirmed match", () => {
  // Puts the match back, so the test can run again without a database reset.
  test.beforeEach(async () => {
    await asSystem(async (sql) => {
      await sql.query("update public.guardian_contacts set pending_family_match_id = $2 where id = $1", [
        SEEDED.form,
        SEEDED.family,
      ])
      await sql.query(
        "update public.leads set guardian_contact_id = $1, returning_family_joined = true where id = any ($2)",
        [SEEDED.form, [SEEDED.upendo.id, SEEDED.furaha.id]],
      )
    })
  })

  test("staff confirm it, naming both children it moves, and both join the Family", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${SEEDED.upendo.id}`)

    const family = parentCard(page)
    await expect(family.getByText("Unconfirmed Family match")).toBeVisible()
    await expect(family).toContainText("Khadija Kinship")
    await expect(page.getByRole("region", { name: "Family", exact: true })).toHaveCount(0)

    // Until it is confirmed, the Family page from this record leaves Khadija's own child out.
    await page.getByRole("link", { name: "Family", exact: true }).click()
    await expect(familyCard(page, SEEDED.furaha.name)).toBeVisible()
    await expect(familyCard(page, SEEDED.known.name)).toHaveCount(0)
    await page.goto(`/staff/applicants/${SEEDED.upendo.id}`)

    await family.getByRole("button", { name: "Confirm match" }).click()
    const confirm = family.getByRole("form", { name: "Confirm" })
    await expect(confirm).toContainText("Confirming moves these 2 children into Khadija Kinship's Family:")
    await expect(confirm.getByRole("listitem")).toHaveText([
      `${SEEDED.upendo.name} ${SEEDED.upendo.number}`,
      `${SEEDED.furaha.name} ${SEEDED.furaha.number}`,
    ])
    await confirm.getByRole("button", { name: "Confirm" }).click()

    await expect(family).toContainText("Match confirmed. 2 children are now in the Family.")
    await expect(family.getByText("Unconfirmed Family match")).toHaveCount(0)
    // The lead now shares the Family's parent or guardian.
    await expect(family).toContainText("Khadija Kinship")
    await expect(family).not.toContainText("Khadija A. Kinship")

    // It stays after a reload, and the other child moved too: all three are on the Family page.
    await page.goto(`/staff/applicants/${SEEDED.furaha.id}`)
    await expect(page.getByText("Unconfirmed Family match")).toHaveCount(0)
    await expect(page.getByText("Returning family", { exact: true })).toBeVisible()
    await page.getByRole("link", { name: "Family", exact: true }).click()
    for (const child of [SEEDED.known, SEEDED.upendo, SEEDED.furaha]) await expect(familyCard(page, child.name)).toBeVisible()
  })
})

test.describe("settling a match of the test's own", () => {
  test("rejecting clears the match and the Returning family badge", async ({ page }) => {
    const match = await unconfirmedMatch()
    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${match.appliedId}`)

    await expect(page.getByText("Returning family", { exact: true })).toBeVisible()
    const family = parentCard(page)
    await family.getByRole("button", { name: "Reject match" }).click()
    const reject = family.getByRole("form", { name: "Reject" })
    await expect(reject.getByRole("listitem")).toHaveCount(1)
    await reject.getByRole("button", { name: "Reject" }).click()

    await expect(family).toContainText("Match rejected. The children are no longer linked to that Family.")
    await expect(family.getByText("Unconfirmed Family match")).toHaveCount(0)
    await expect(page.getByText("Returning family", { exact: true })).toHaveCount(0)
  })

  test("the known Family's lead leaves the form's child out until the match is confirmed", async ({ page }) => {
    const match = await unconfirmedMatch()
    await signIn(page, ADMISSIONS)

    await page.goto(`/staff/applicants/${match.knownId}`)
    // A match is settled from the child the form sent, not from here.
    await expect(page.getByRole("button", { name: "Confirm match" })).toHaveCount(0)
    // Alone on its parent or guardian until then: no Family, and its Family page shows it alone.
    await expect(page.getByRole("link", { name: "Family", exact: true })).toHaveCount(0)
    await expect(page.getByRole("link", { name: "Open Family", exact: true })).toHaveCount(0)
    await page.goto(`/staff/family?student=${match.knownId}`)
    await expect(familyCard(page, match.known)).toBeVisible()
    await expect(familyCard(page, match.applied)).toHaveCount(0)
  })

  test("separating a sibling gives them their own parent or guardian and takes the badge away", async ({ page }) => {
    const match = await unconfirmedMatch()
    const staff = await signedIn(ADMISSIONS)
    const known = await getLead(staff, match.knownId)
    if (!known.ok) throw new Error("setup failed")
    const sibling = `Sibling ${randomUUID().slice(0, 6)}`
    const joined = await createLead(staff, {
      guardian: { contactId: known.data.contact!.id },
      student: { fullName: sibling, className: "KG 1", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
      start: { kind: "walk-in", visitDate: tanzaniaToday() },
    })
    if (!joined.ok) throw new Error("setup failed")

    await signIn(page, ADMISSIONS)
    await page.goto(`/staff/applicants/${joined.data.leadId}`)
    await expect(page.getByText("Returning family", { exact: true })).toBeVisible()
    const family = parentCard(page)
    await family.getByRole("button", { name: "Separate from this Family" }).click()
    const separate = family.getByRole("form", { name: "Separate" })
    await expect(separate.getByRole("listitem")).toHaveText([new RegExp(match.known)])
    await separate.getByRole("button", { name: "Separate" }).click()

    await expect(family).toContainText("Separated from the Family. This applicant now has a parent or guardian contact of their own.")
    await expect(page.getByText("Returning family", { exact: true })).toHaveCount(0)
    await expect(family).toContainText(match.parent)
    // Alone on the new contact: no Family.
    await expect(page.getByRole("link", { name: "Family", exact: true })).toHaveCount(0)
  })

  test("the Accountant sees the Family and the match, with nothing to settle", async ({ page }) => {
    const match = await unconfirmedMatch()
    await signIn(page, ACCOUNTANT)
    await page.goto(`/staff/applicants/${match.appliedId}`)

    await expect(parentCard(page).getByText("Unconfirmed Family match")).toBeVisible()
    for (const name of ["Confirm match", "Reject match", "Separate from this Family"]) {
      await expect(page.getByRole("button", { name })).toHaveCount(0)
    }
  })
})
