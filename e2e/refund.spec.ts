import { randomUUID } from "node:crypto"

import { formatDate } from "@/lib/school-calendar"
import { recordSeatCall } from "@/lib/services/seat-calls"

import { dayMonth } from "../app/staff/follow-ups/seat-call-words"
import { addCurrentStudent } from "../tests/support/current-students"
import { asSystem, createThrowawayStaff, signedIn } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"
import { payDeposit, pupil, streamYear, today, type StreamYear } from "./streams"

// Record a refund (#590, slice C4; prototype Seat Map Build 2 v3, "Lost seat
// and refund"): a new student, or a current student, whose seat went to
// another family is on Lost seats; the School fee tab offers "Refund the
// parent", and the refund closes the application as Declined, No seat
// available. The test claims a
// year of its own (e2e/streams.ts). Every name is made up. Behaviour only;
// screenshots in the PR prove the look.

let years: StreamYear[] = []
let leads: string[] = []
let students: string[] = []

test.afterEach(async () => {
  // A child left on Lost seats leaves it when declined; a current student is withdrawn.
  if (students.length) {
    await asSystem(async (sql) => {
      await sql.query("select set_config('app.current_student_path', 'withdraw', true)")
      await sql.query(
        `update public.leads set current_student_withdrawn = true, status = 'Declined', declined_reason = 'Other',
           declined_explanation = 'Test student withdrawn', declined_at = now(), status_before_decline = 'Interviewed'
         where id = any ($1) and status <> 'Declined'`,
        [students],
      )
    })
  }
  if (leads.length) {
    await asSystem((sql) =>
      sql.query(
        `update public.leads set status = 'Declined', declined_reason = 'Other', declined_explanation = 'Test lead closed',
           declined_at = now(), status_before_decline = status
         where id = any ($1) and status <> 'Declined'`,
        [leads],
      ),
    )
  }
  await Promise.all(years.map((each) => each.done()))
  years = []
  leads = []
  students = []
})

/**
 * A child who paid the 300,000 deposit and lost the seat to another child's
 * payment, as the claim records it; the parent wants the money back. A
 * current student loses it to the whole fee, when every stream has 50; or,
 * `orange`, loses an unpaid seat, pays nothing and gets no call.
 */
async function lostChild({ current = false, orange = false }: { current?: boolean; orange?: boolean } = {}) {
  const fixture = await streamYear()
  years.push(fixture)
  const { year, className } = fixture
  let child: { id: string; name: string }
  if (current) {
    const name = `REFUND ${randomUUID().slice(0, 6).toUpperCase()} PUPIL`
    child = { id: await asSystem((sql) => addCurrentStudent(sql, year, className, { name })), name }
    students.push(child.id)
  } else {
    child = await pupil(year, className)
    leads.push(child.id)
  }
  const taker = await pupil(year, className)
  leads.push(taker.id)
  if (!orange) await payDeposit(child.id)
  await payDeposit(taker.id)
  const lostSeatId = await asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string }>(
      `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
       values ($1, $2, $3, null, 'A', 'Mixed', $4, (select p.id from public.school_fee_payments p where p.lead_id = $4 limit 1), $5)
       returning id`,
      [child.id, year, className, taker.id, orange ? "orange" : "whole_fee"],
    )
    return rows[0].id
  })
  if (orange) return { ...child, className, lostSeatId }
  const called = await recordSeatCall(await signedIn(ADMISSIONS), {
    leadId: child.id,
    kind: "lost",
    outcome: "refund",
    promisedOn: null,
    note: null,
    requestId: randomUUID(),
  })
  if (!called.ok) throw new Error(`call failed: ${JSON.stringify(called.error)}`)
  return { ...child, className, lostSeatId }
}

test("staff who record payments record a refund, and the application closes as Declined, No seat available", async ({ page }) => {
  const child = await lostChild()
  const name = child.name.toUpperCase()

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  await page.goto(`/staff/applicants/${child.id}?tab=school-fee`)
  const header = page.locator("header").filter({ has: page.getByRole("heading", { level: 1, name }) })
  await expect(header).toContainText("Lost seat")
  await expect(header).toContainText("Waiting for a stream")

  const step = page.getByRole("region", { name: "Refund the parent" })
  await expect(step).toContainText(`Lost the seat in ${child.className} A on ${dayMonth(today)}. The parent wants the money back.`)
  await step.getByRole("button", { name: "Record a refund" }).click()

  const sheet = page.getByRole("dialog", { name: "Record a refund" })
  await expect(sheet).toContainText(`${name} · ADMSN-`)
  const amount = sheet.getByLabel("Amount (TZS)")
  await expect(amount).toHaveValue("300,000")
  await expect(sheet).toContainText("Up to TZS 300,000, what the family paid.")
  await expect(sheet).toContainText("The application then closes: Declined, No seat available.")

  // More than the family paid is refused at the review.
  await amount.fill("300,001")
  await sheet.getByRole("button", { name: "Review the refund" }).click()
  await expect(sheet.getByRole("alert")).toHaveText("A refund can't be more than what the family paid.")

  await amount.fill("300,000")
  await sheet.getByLabel("Note (optional)").fill("Cash to the mother.")
  await sheet.getByRole("button", { name: "Review the refund" }).click()
  const review = sheet.getByRole("region", { name: "Review the refund" })
  await expect(review).toContainText("Check this refund before you confirm it. Once recorded, it can't be changed.")
  await expect(review).toContainText(`TZS 300,000Paid back ${formatDate(today)}`)
  await expect(review).toContainText("TZS 0now TZS 300,000")
  await expect(review).toContainText("Nonenow Deposit")
  await expect(review).toContainText("DeclinedNo seat available")
  // Change goes back to the form as it was typed.
  await sheet.getByRole("button", { name: "Change" }).click()
  await expect(sheet.getByLabel("Note (optional)")).toHaveValue("Cash to the mother.")
  await sheet.getByRole("button", { name: "Review the refund" }).click()
  await sheet.getByRole("button", { name: "Confirm the refund" }).click()

  await expect(page.getByRole("status").filter({ hasText: "Refund recorded" })).toBeVisible()
  await expect(sheet).toBeHidden()
  await expect(header).toContainText("Declined")
  await expect(header).not.toContainText("Lost seat")
  await expect(page.getByRole("region", { name: "Refund the parent" })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "The application is closed" })).toContainText(
    `Declined, No seat available. Refund of TZS 300,000 recorded on ${formatDate(today)}.`,
  )
  const refund = page.getByRole("list", { name: "Payments" }).getByRole("listitem").filter({ hasText: "Paid back" })
  await expect(refund).toContainText("Refund")
  await expect(refund).toContainText(`Paid back ${formatDate(today)}. Recorded by ${ACCOUNTANT.name}`)
  await expect(refund).toContainText("TZS 300,000")
})

test("staff who may view payments but not record them see the step without Record a refund", async ({ page }) => {
  const child = await lostChild()
  const viewer = await createThrowawayStaff(["leads.view", "payments.view"])

  await signInOnce(page, viewer.email, viewer.password)
  await page.goto(`/staff/applicants/${child.id}?tab=school-fee`)
  await expect(page.getByRole("region", { name: "Refund the parent" })).toContainText("The parent wants the money back.")
  await expect(page.getByRole("button", { name: "Record a refund" })).toHaveCount(0)
})

test("a current student on Lost seats gets the same chips, Refund the parent and Record a refund", async ({ page }) => {
  const child = await lostChild({ current: true })

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  await page.goto(`/staff/applicants/${child.id}?tab=school-fee`)
  const header = page.locator("header").filter({ has: page.getByRole("heading", { level: 1, name: child.name }) })
  await expect(header).toContainText("Current student")
  await expect(header).toContainText("Lost seat")
  await expect(header).toContainText("Waiting for a stream")

  const step = page.getByRole("region", { name: "Refund the parent" })
  await expect(step).toContainText(`Lost the seat in ${child.className} A on ${dayMonth(today)}. The parent wants the money back.`)
  await step.getByRole("button", { name: "Record a refund" }).click()
  const sheet = page.getByRole("dialog", { name: "Record a refund" })
  await expect(sheet).toContainText(`${child.name} · ADMSN-`)
  await expect(sheet.getByLabel("Amount (TZS)")).toHaveValue("300,000")
  await sheet.getByLabel("Amount (TZS)").fill("100,000")
  await sheet.getByRole("button", { name: "Review the refund" }).click()
  await expect(sheet.getByRole("region", { name: "Review the refund" })).toContainText("TZS 200,000now TZS 300,000")
  await sheet.getByRole("button", { name: "Confirm the refund" }).click()

  await expect(page.getByRole("status").filter({ hasText: "Refund recorded" })).toBeVisible()
  await expect(header).toContainText("Declined")
  await expect(header).not.toContainText("Lost seat")
  await expect(page.getByRole("region", { name: "The application is closed" })).toContainText(
    `Declined, No seat available. Refund of TZS 100,000 recorded on ${formatDate(today)}.`,
  )
})

test("a current student who lost an unpaid seat waits for no stream and has nothing to refund", async ({ page }) => {
  const child = await lostChild({ current: true, orange: true })

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  await page.goto(`/staff/applicants/${child.id}?tab=school-fee`)
  const header = page.locator("header").filter({ has: page.getByRole("heading", { level: 1, name: child.name }) })
  await expect(header).toContainText("Lost seat")
  await expect(header).not.toContainText("Waiting for a stream")
  await expect(page.getByRole("region", { name: "School fee", exact: true })).toBeVisible()
  await expect(page.getByRole("region", { name: "Refund the parent" })).toHaveCount(0)
})
