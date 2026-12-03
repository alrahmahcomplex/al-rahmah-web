import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { formatShillings } from "@/app/staff/fees/format"
import { getLeadFee } from "@/lib/services/lead-fees"
import { createLead } from "@/lib/services/leads"
import { tanzaniaToday } from "@/lib/school-calendar"

import { asSystem, createThrowawayStaff, inRolledBackTransaction, signedIn } from "../tests/support/db"
import { ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// The school split at the desk (part 6c, #621): check-in offers a brother or
// sister in the other school by name and class, a Yes needs no fee read, and
// the save works the fee out across both schools; the top bar search finds
// only the viewer's school.

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(0, 26))).join("")
const phone = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const open = (page: Page) => page.locator(".gf-step.gf-open")
const go = (page: Page, name: string | RegExp) => open(page).getByRole("button", { name, exact: typeof name === "string" })
const pick = (page: Page, name: string | RegExp) =>
  open(page).locator("label").filter({ has: page.getByRole("radio", { name, exact: typeof name === "string" }) }).click()

/**
 * A mother on file with a FORM 2 daughter registered at the desk, and an
 * Admission form she sent for a KG 1 son with the same father's name, waiting
 * for its visit.
 */
async function familyAcrossSchools() {
  const contactId = randomUUID()
  const [sister, brother] = [randomUUID(), randomUUID()]
  const last = `Z${letters(6)}`
  const father = `JUMA SALIM ${last}`
  const names = { sister: `AMINA${letters(3)} JUMA ${last}`, brother: `HAMISI${letters(3)} JUMA ${last}` }
  const numbers = await asSystem(async (sql) => {
    const { rows: years } = await sql.query<{ year: number }>(
      "select min(enrollment_year)::int as year from public.fee_schedules where enrollment_year >= extract(year from public.tanzania_today())::int",
    )
    const year = years[0].year
    await sql.query(
      "insert into public.guardian_contacts (id, full_name, phone, origin) values ($1, $2, public.normalize_phone($3), 'admission_form')",
      [contactId, `MWANAIDI SALIM ${last}`, phone()],
    )
    const taken: string[] = []
    for (const [id, name, gender, className, status] of [
      [sister, names.sister, "Girl", "FORM 2", "Visited"],
      [brother, names.brother, "Boy", "KG 1", "Applied"],
    ]) {
      const { rows } = await sql.query<{ admission_number: string }>(
        `insert into public.leads (id, admission_number, student_name, father_full_name, father_full_name_source, gender, class_name,
                                   enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship, visit_date)
         select $1, free.number, $2, $3, 'entered', $8, $4, $5, 'Day', $6::public.lead_status, $7, 'Mother', case when $6::public.lead_status = 'Visited' then public.tanzania_today() end
         from (select 'ADMSN-' || lpad(n::text, 5, '0') as number from generate_series(0, 99999) n
               where not exists (select 1 from public.leads l where l.admission_number = 'ADMSN-' || lpad(n::text, 5, '0'))
               order by random() limit 1) free
         returning admission_number`,
        [id, name, father, className, year, status, contactId, gender],
      )
      taken.push(rows[0].admission_number)
      // She was registered at the desk: her own sibling choice, in no group,
      // so his form puts them in no legacy group.
      if (id === sister)
        await sql.query(
          "insert into public.sibling_group_members (lead_id, group_id, legacy, cause, sibling_choice_made) values ($1, null, false, 'registration', true)",
          [sister],
        )
    }
    await sql.query(
      "insert into public.admission_submissions (submission_key, payload_hash, child_count, contact_id, outcomes) values ($1, repeat('a', 64), 1, $2, $3)",
      [randomUUID(), contactId, JSON.stringify({ "0": { result: "created", lead_id: brother, admission_number: taken[1] } })],
    )
    return taken
  })
  return { sister, brother, names, brotherNumber: numbers[1] }
}

test.describe("a brother or sister in the other school", () => {
  test.describe.configure({ timeout: 120_000 })

  test("check-in offers her by name and class, the Yes finishes without her fee, and the record shows the fee worked out", async ({ page }) => {
    const family = await familyAcrossSchools()
    const desk = await createThrowawayStaff(["leads.view", "leads.edit", "visits.record", "payments.view", "school.primary"])
    await signIn(page, desk)
    await page.goto(`/staff/check-in/${family.brother}`)
    await expect(page.getByRole("heading", { level: 1 })).toContainText("family")

    // The answers the form left: the custodian, who brought him, the fees.
    await expect(open(page).getByRole("heading", { name: /Who is the custodian of/ })).toBeVisible()
    await go(page, "Continue").click()
    await expect(open(page).getByRole("heading", { name: /^Who brought .* today\?$/ })).toBeVisible()
    await pick(page, /^MWANAIDI/)
    await expect(open(page).getByRole("heading", { name: /^Check the fees/ })).toBeVisible()
    await go(page, "Looks right").click()
    await go(page, /^Record the visit/).click()

    // The save asks about his sister in the secondary school: her name and class, no Admission Number.
    const yes = open(page).getByRole("radio", { name: new RegExp(`^Yes, sibling of ${family.names.sister}`) })
    await expect(yes).toBeVisible({ timeout: 15_000 })
    await expect(open(page).getByText("FORM 2 · already on file")).toBeVisible()
    await pick(page, new RegExp(`^Yes, sibling of ${family.names.sister}`))

    // No row for her, and his row guesses nothing.
    await expect(open(page).getByRole("heading", { name: "Check the fees and the sibling discount" })).toBeVisible()
    const fees = open(page).getByRole("table", { name: "School fees and the sibling discount" })
    await expect(fees).not.toContainText(family.names.sister)
    await expect(fees.getByRole("row").filter({ hasText: family.names.brother })).toContainText(
      "The fee is worked out when you save, because the sibling is in the other school.",
    )
    await go(page, "Looks right").click()
    await go(page, /^Record the visit/).click()
    await expect(page.getByRole("heading", { name: "Visit recorded" })).toBeVisible({ timeout: 15_000 })

    // Linked across the schools: he gets the Sibling 10%, and his record shows it.
    const groups = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ lead_id: string; group_id: string }>(
        "select lead_id, group_id from public.sibling_group_members where lead_id = any ($1::uuid[])",
        [[family.sister, family.brother]],
      )
      return rows
    })
    expect(groups).toHaveLength(2)
    expect(groups[0].group_id).toBe(groups[1].group_id)
    const fee = await getLeadFee(await signedIn(ADMISSIONS), family.brother)
    if (!fee.ok || fee.data.kind !== "fee") throw new Error("the fee could not be read")
    expect(fee.data.schoolFee).toBe(fee.data.bandFee * 0.9)
    await page.goto(leadUrl(family.brother))
    await expect(page.getByRole("region", { name: "School fee summary" })).toContainText(formatShillings(fee.data.schoolFee))
  })

  test("the top bar search finds only the students in the viewer's school", async ({ page }) => {
    const token = `ZZ${letters(6)}`
    const admissions = await signedIn(ADMISSIONS)
    for (const className of ["STD 4", "FORM 2"] as const) {
      const created = await createLead(admissions, {
        guardian: { contact: { fullName: `MARIAMU ${token}`, relationship: "Mother", phone: phone() } },
        student: { fullName: `${className === "STD 4" ? "ASHA" : "BARAKA"} ${token}`, className, enrollmentYear: Number(tanzaniaToday().slice(0, 4)) + 1, dayOrBoarding: "Day" },
        start: { kind: "walk-in", visitDate: tanzaniaToday() },
      })
      if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
    }
    const primary = await createThrowawayStaff(["leads.view", "school.primary"])
    await signIn(page, primary)
    const box = page.getByRole("combobox", { name: "Search the staff app" })
    await box.fill(token)
    const applicants = page.getByRole("listbox", { name: "Search results" }).getByRole("group", { name: "Applicants", exact: true })
    await expect(applicants.getByRole("option", { name: new RegExp(`ASHA ${token}`, "i") })).toBeVisible({ timeout: 20_000 })
    await expect(applicants.getByRole("option", { name: new RegExp(`BARAKA ${token}`, "i") })).toHaveCount(0)
  })
})
