import { randomInt } from "node:crypto"

import { asSystem, unusedAdmissionNumber } from "../tests/support/db"
import { MANAGER } from "../tests/support/fixtures"

import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"

// The search on Re-applications (#726): the box narrows the list the server
// reads, and the search stays in the URL through the pills, the pages and Back.

const PER_PAGE = 50

const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + randomInt(26))).join("")

// Two students of one made-up last name, with fixture details: ASHA with 51
// unreviewed re-applications and a reviewed one, BAKARI with one unreviewed.
async function reApplied() {
  const last = `M${letters(8)}`
  const phone = `+2557${String(randomInt(10_000_000, 100_000_000))}`
  const contactId = await asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string }>(
      "insert into public.guardian_contacts (full_name, phone, origin) values ($1, $2, 'admission_form') returning id",
      [`MWANAIDI ${last}`, phone],
    )
    return rows[0].id
  })
  const add = async (first: string, waiting: number, reviewed: number) => {
    const admissionNumber = await unusedAdmissionNumber()
    await asSystem((sql) =>
      sql.query(
        `with lead as (
           insert into public.leads (admission_number, student_name, class_name, enrollment_year, day_or_boarding, status, guardian_contact_id, custodian_relationship)
           values ($1, $2, 'STD 3', $3, 'Day', 'Applied', $4, 'Mother') returning id
         )
         insert into public.re_applications
           (lead_id, submission_key, contact_name, relationship, phone, phone_as_sent, student_name, class_name, enrollment_year, day_or_boarding, reviewed_at, reviewed_by)
         select lead.id, gen_random_uuid(), $5, 'Mother', $6, $6, $2, 'STD 3', $3, 'Day',
           case when n <= $8 then now() end, case when n <= $8 then $9::uuid end
         from lead, generate_series(1, $7::int) as n`,
        [admissionNumber, `${first} ${last}`, new Date().getFullYear() + 1, contactId, `MWANAIDI ${last}`, phone, waiting + reviewed, reviewed, MANAGER.id],
      ),
    )
    return admissionNumber
  }
  await add("ASHA", PER_PAGE + 1, 1)
  const bakari = await add("BAKARI", 1, 0)
  return { last, bakari }
}

test("staff search Re-applications by name and Admission Number, and the search stays in the URL", async ({ page }) => {
  const { last, bakari } = await reApplied()
  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto("/staff/re-applications?page=2")

  const box = page.getByRole("searchbox", { name: "Search re-applications by name or Admission Number" })
  const students = page.getByRole("table", { name: "Re-applications" }).getByRole("row")
  const count = page.getByRole("region", { name: "Results" })
  const inUrl = (params: Record<string, string>) => expect(page).toHaveURL((url) => url.search === (Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""))

  // Typing narrows the list from its first page, and the box keeps the typing and the focus.
  const q = last.toLowerCase()
  await box.pressSequentially(q, { delay: 40 })
  await inUrl({ q })
  await expect(count).toContainText(`${PER_PAGE + 2} matching unreviewed re-applications`)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(q)

  // The pages keep the search.
  await page.getByRole("link", { name: "Next page" }).click()
  await inUrl({ q, page: "2" })
  await expect(students).toHaveCount(3)

  // So do the pills, from the first page.
  await page.getByRole("link", { name: "Reviewed", exact: true }).click()
  await inUrl({ reviewed: "1", q })
  await expect(count).toContainText("1 matching reviewed re-application")
  await expect(students).toHaveCount(2)

  // An Admission Number no reviewed form has: the no-match state, and its link clears the search.
  await box.fill(bakari)
  await expect(count).toContainText(`No reviewed re-application matches “${bakari}”.`)
  await count.getByRole("link", { name: "Clear the search" }).click()
  await inUrl({ reviewed: "1" })
  await expect(box).toHaveValue("")

  // Back brings the search back into the box, and the other pill finds the student.
  await page.goBack()
  await expect(box).toHaveValue(bakari)
  await page.getByRole("link", { name: "Unreviewed", exact: true }).click()
  await inUrl({ q: bakari })
  await expect(students).toHaveCount(2)
  await expect(students.nth(1)).toContainText(`BAKARI ${last}`)

  // Characters a query reads as its own are only text, and the box's own button clears the search.
  await box.fill(`%_*\\,("')`)
  await expect(count).toContainText("No unreviewed re-application matches")
  await page.getByRole("search").getByRole("button", { name: "Clear the search" }).click()
  await inUrl({})
  await expect(students).not.toHaveCount(0)
})
