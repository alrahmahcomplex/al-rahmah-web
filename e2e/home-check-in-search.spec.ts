import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { recordVisit } from "@/lib/services/leads"
import { tanzaniaToday } from "@/lib/school-calendar"

import { asSystem, inRolledBackTransaction, signedIn } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Home's check-in bar as you type (prototype TP1NeoihcdmrhDAmnuuPXY v1): the
// first letter lists the Admission form children still waiting for their
// visit, a row opens the family's check-in, and Find the family still looks
// a number up as before. Every run sends its own made-up forms; their names
// carry a token no other name holds.

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

type Form = { ids: string[]; numbers: string[]; names: string[] }

/** One Admission form, as the form saves it: the parent, each child's lead, and the submission that created them. */
async function sentForm(firsts: string[], surname: string): Promise<Form> {
  const contactId = randomUUID()
  const ids = firsts.map(() => randomUUID())
  const names = firsts.map((first) => `${first} ${letters(6)} ${surname}`)
  const year = await inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ year: number }>(
      "select min(enrollment_year)::int as year from public.fee_schedules where enrollment_year >= extract(year from public.tanzania_today())::int",
    )
    return rows[0].year
  })
  const numbers = await asSystem(async (sql) => {
    await sql.query("insert into public.guardian_contacts (id, full_name, phone, origin) values ($1, $2, public.normalize_phone($3), 'admission_form')", [
      contactId,
      `PARENT ${letters(6)}`,
      phone(),
    ])
    const taken: string[] = []
    for (const [i, name] of names.entries()) {
      const { rows } = await sql.query<{ admission_number: string }>(
        `insert into public.leads (id, admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship)
         select $1, free.number, $2, 'KG 2', $3, 'Day', 'Applied', $4, 'Mother'
         from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(10000, 99999) n
               where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0'))
               order by random() limit 1) free
         returning admission_number`,
        [ids[i], name, year, contactId],
      )
      taken.push(rows[0].admission_number)
    }
    const outcomes = Object.fromEntries(ids.map((id, i) => [String(i), { result: "created", lead_id: id, admission_number: taken[i] }]))
    await sql.query("insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes) values ($1, repeat('a', 64), $2, $3, $4)", [
      randomUUID(),
      ids.length,
      contactId,
      JSON.stringify(outcomes),
    ])
    return taken
  })
  return { ids, numbers, names }
}

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await page.goto("/staff")
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible()
}

const bar = (page: Page) => page.getByRole("search", { name: "Check in a family" })
const field = (page: Page) => bar(page).getByRole("combobox", { name: "Student name or Admission Number" })
const list = (page: Page) => bar(page).getByRole("listbox", { name: "Families waiting for their visit" })
const rows = (page: Page) => list(page).getByRole("option")

const token = `CK${letters(8)}`
let family: Form
let visited: Form

test.beforeAll(async () => {
  family = await sentForm(["AMINATA", "HAMISI"], token)
  await sentForm(["NEEMA"], token)
  visited = await sentForm(["JUMA"], token)
  const done = await recordVisit(await signedIn(ADMISSIONS), visited.ids[0], tanzaniaToday())
  if (!done.ok) throw new Error(`visit failed: ${JSON.stringify(done.error)}`)
})

test.describe("the check-in bar as you type", () => {

  test("any order of name starts, or the number without ADMSN- or its zeros, finds the child; clicking a row opens the family's check-in", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await field(page).fill(`${token.slice(0, 5)} hami`)
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page)).toContainText(family.names[1])

    await field(page).fill(family.numbers[1].replace(/^ADMSN-0*/, ""))
    await expect(rows(page).filter({ hasText: family.names[1] })).toHaveCount(1)
    await rows(page).filter({ hasText: family.names[1] }).click()
    await expect(page).toHaveURL(new RegExp(`/staff/check-in/${family.ids[1]}$`))
  })

  test("the arrows move, Enter opens the active row, and either sibling opens the same family check-in", async ({ page }) => {
    await signIn(page, ADMISSIONS)
    await field(page).fill(token)
    await expect(rows(page)).toHaveCount(3)
    await field(page).press("ArrowDown")
    await field(page).press("ArrowDown")
    await expect(field(page)).toHaveAttribute("aria-activedescendant", (await rows(page).nth(2).getAttribute("id"))!)
    await field(page).press("ArrowUp")
    await field(page).press("Enter")
    await expect(page).toHaveURL(new RegExp(`/staff/check-in/${family.ids[0]}$`))
    await expect(page.getByText(`Admission Number ${family.numbers[0]}, sent from the Admission form on`)).toBeVisible()
    const heading = await page.getByRole("heading", { level: 1 }).textContent()
    expect(heading).toMatch(/^Check in the .+ family$/)

    // The other sibling's row opens the same family.
    await page.goto("/staff")
    await field(page).fill(`${token} hami`)
    await expect(rows(page)).toHaveCount(1)
    await field(page).press("Enter")
    await expect(page).toHaveURL(new RegExp(`/staff/check-in/${family.ids[1]}$`))
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!)
  })
})

test.describe("who may use it", () => {
  test("staff who may view leads but not check in open the student's record from a row", async ({ page }) => {
    await signIn(page, ACCOUNTANT)
    await field(page).fill(`${token} hami`)
    await expect(rows(page)).toHaveCount(1)
    await rows(page).click()
    await expect(page).toHaveURL(new RegExp(`/staff/applicants/${family.ids[1]}$`))
  })
})
