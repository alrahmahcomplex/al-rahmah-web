import { randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"

import { addCurrentStudent, flushSeats } from "../tests/support/current-students"
import { asSystem } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS } from "../tests/support/fixtures"
import { chooseOption } from "./kit-parts"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"
import { open, payDeposit, pupil, streamYear, today, yesterday, type StreamYear } from "./streams"

// Record a payment when the class has no empty seat (#590, slice C2;
// prototype Seat Map Build 2 v3): an orange seat goes, the child goes over
// the seats, the whole fee takes a seat at 50, and a smaller payment is
// refused at 50 with the Manager's new stream. The test claims a year of its
// own (e2e/streams.ts), whose first instalment fell due on 1 Nov 2026, so an
// orange seat whose parent gave no date can go. Every name is made up.
// Behaviour only; screenshots in the PR prove the look.

let years: StreamYear[] = []
let students: string[] = []

test.afterEach(async () => {
  if (students.length) {
    await asSystem(async (sql) => {
      await sql.query("select set_config('app.current_student_path', 'withdraw', true)")
      await sql.query(
        `update public.leads set current_student_withdrawn = true, status = 'Declined', declined_reason = 'Other',
           declined_explanation = 'Test student withdrawn', declined_at = now(), status_before_decline = 'Interviewed'
         where id = any ($1)`,
        [students],
      )
    })
  }
  await Promise.all(years.map((each) => each.done()))
  years = []
  students = []
})

async function claimYear() {
  const fixture = await streamYear()
  years.push(fixture)
  return fixture
}

/** Current students who have not paid, placed in the class's streams. */
async function currents(year: number, className: string, names: string[]): Promise<string[]> {
  const ids = await asSystem(async (sql) => {
    const made: string[] = []
    for (const name of names) made.push(await addCurrentStudent(sql, year, className, { name }))
    await flushSeats(sql)
    return made
  })
  students.push(...ids)
  return ids
}

const madeUp = (word: string) => `${word} ${randomUUID().slice(0, 6).toUpperCase()} PUPIL`

/** "1 Dec": today, as the review says the day of a call. */
const todayChip = () => {
  const [y, m, d] = today.split("-").map(Number)
  const day = new Date(Date.UTC(y, m - 1, d))
  return `${day.getUTCDate()} ${day.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`
}

async function startPayment(page: Page, leadId: string, type: string, amount: string | null) {
  await page.goto(leadUrl(leadId, "School fee"))
  const section = page.getByRole("region", { name: "School fee" })
  await section.getByRole("button", { name: "Record payment" }).click()
  const form = page.getByRole("form", { name: "Record payment" })
  await chooseOption(form.getByLabel("Payment type"), type)
  if (amount !== null) await form.getByLabel("Amount (TZS)").fill(amount)
  await form.getByRole("button", { name: "Review payment" }).click()
  return { section, form, review: page.getByRole("region", { name: "Review payment" }) }
}

test("a deposit takes an orange seat whose parent gave no date; the seats changing after the review refuse it", async ({ page }) => {
  const { year, className } = await claimYear()
  await open(year, className, "A", "Mixed", 1)
  const orangeName = madeUp("ORANGE")
  const [orange] = await currents(year, className, [orangeName])
  await asSystem((sql) =>
    sql.query(
      `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id)
       values ($1, $2, 'orange', 'no_date', $3, $4)`,
      [orange, year, ADMISSIONS.id, randomUUID()],
    ),
  )
  const payer = await pupil(year, className, "Girl")
  const first = payer.name.split(" ")[0].toUpperCase()

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  let { section, review } = await startPayment(page, payer.id, "Initial deposit", "300,000")
  await expect(review).toContainText(
    `No empty seat for girls in ${className}. This payment takes the orange seat of ${orangeName}. Their parent gave no date on ${todayChip()}.`,
  )
  await expect(review.getByRole("definition").filter({ hasText: `${className} A` })).toBeVisible()

  // Before the payment is confirmed, the parent promises a date: the seat stays.
  await asSystem((sql) =>
    sql.query(
      `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, promised_on, called_by, request_id)
       values ($1, $2, 'orange', 'pays_by_date', (now() + interval '10 days')::date, $3, $4)`,
      [orange, year, ADMISSIONS.id, randomUUID()],
    ),
  )
  await review.getByRole("button", { name: "Confirm payment" }).click()
  const form = page.getByRole("form", { name: "Record payment" })
  await expect(form.getByRole("alert")).toHaveText("The seats in this class changed after the review. Review the payment again.")

  // The date passes unpaid (a call says no date again): the review shows it, and the payment takes the seat.
  await asSystem((sql) =>
    sql.query(
      `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, called_by, request_id, recorded_at)
       values ($1, $2, 'orange', 'no_date', $3, $4, now() + interval '1 second')`,
      [orange, year, ADMISSIONS.id, randomUUID()],
    ),
  )
  await form.getByRole("button", { name: "Review payment" }).click()
  review = page.getByRole("region", { name: "Review payment" })
  await expect(review).toContainText(`This payment takes the orange seat of ${orangeName}.`)
  await review.getByRole("button", { name: "Confirm payment" }).click()
  section = page.getByRole("region", { name: "School fee" })
  await expect(section.getByRole("status")).toHaveText(
    `Deposit recorded. ${first} has a seat in ${className} A. ${orangeName} goes to Lost seats on Follow-ups.`,
  )
})

test("with no seat that can go, a deposit goes over the seats of the stream with the fewest students", async ({ page }) => {
  const { year, className } = await claimYear()
  await open(year, className, "A", "Boys", 2)
  await open(year, className, "B", "Boys", 1)
  for (let i = 0; i < 3; i++) await payDeposit((await pupil(year, className, "Boy")).id, yesterday)
  const boy = await pupil(year, className, "Boy")
  const first = boy.name.split(" ")[0].toUpperCase()

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  const { section, review } = await startPayment(page, boy.id, "Initial deposit", "300,000")
  await expect(review).toContainText(
    `No empty seat for boys in ${className}, and no orange seat can go. ${first} goes over the seats of ${className} B (Boys), the stream with the fewest students.`,
  )
  const after = review.getByRole("definition").filter({ hasText: `${className} B (Boys)` })
  await expect(after).toContainText("Over by 1")
  await expect(after).toContainText("2 of 1 seats · a stream holds up to 50")

  // The Accountant may ask the Manager for a new stream instead.
  await review.getByRole("button", { name: "Ask the Manager to open a new stream instead" }).click()
  await expect(review.getByRole("button", { name: "Request sent" })).toBeDisabled()

  await review.getByRole("button", { name: "Confirm payment" }).click()
  await expect(section.getByRole("status")).toHaveText(`Deposit recorded. ${first} has a seat in ${className} B (Boys), over its seats.`)
})

test("at 50, a deposit is refused with the Manager's new stream, and the whole fee takes the seat of the child who paid least", async ({ page }) => {
  const { year, className } = await claimYear()
  await open(year, className, "A", "Mixed", 50)
  const leastName = madeUp("LEAST")
  const [least] = await currents(year, className, [leastName, ...Array.from({ length: 49 }, () => madeUp("ORANGE"))])
  // The only seat without a padlock that is not an unpaid current student's.
  await payDeposit(least, yesterday)
  const feeOf = (id: string) =>
    asSystem(async (sql) => (await sql.query<{ school_fee: number }>("select school_fee from public.lead_fee_amounts($1)", [id])).rows[0].school_fee)
  const shillings = (n: number) => n.toLocaleString("en-US")
  const payer = await pupil(year, className, "Boy")
  const [fee, leastFee] = [await feeOf(payer.id), await feeOf(least)]
  const first = payer.name.split(" ")[0].toUpperCase()

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  const { section, form } = await startPayment(page, payer.id, "Initial deposit", "300,000")
  await expect(form.getByRole("alert")).toHaveText(
    `Every ${className} stream for boys has 50 students. Only the whole fee, TZS ${shillings(fee)}, can take a seat now.`,
  )
  await form.getByRole("button", { name: "Ask the Manager for a new stream" }).click()
  await expect(form.getByRole("button", { name: "Request sent" })).toBeDisabled()

  await chooseOption(form.getByLabel("Payment type"), "Full payment")
  await form.getByLabel("Amount (TZS)").fill(shillings(fee))
  await form.getByRole("button", { name: "Review payment" }).click()
  const review = page.getByRole("region", { name: "Review payment" })
  await expect(review).toContainText(
    `Every ${className} stream for boys has 50 students. This payment of the whole fee takes the seat of ${leastName}, who paid least: TZS 300,000 of TZS ${shillings(leastFee)}.`,
  )
  await review.getByRole("button", { name: "Confirm payment" }).click()
  await expect(section.getByRole("status")).toHaveText(`Full recorded. ${first} has a seat in ${className} A. ${leastName} goes to Lost seats on Follow-ups.`)
})
