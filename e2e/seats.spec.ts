import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"
import { chooseOption } from "./kit-parts"

import { ACCOUNTANT, MANAGER, type FixtureStaff } from "../tests/support/fixtures"

import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"
import { open, payDeposit, pupil, streamYear, yesterday, type StreamYear } from "./streams"

// Seats in streams (#449): a child no stream can take can't pay the school
// fee; the Accountant asks for a stream, the Manager opens one on Seats, and
// the payment then places the child. Since #590 a full stream still takes a
// payment, over its seats (e2e/seat-claim.spec.ts), so here the class's only
// stream is for girls. The test claims a year of its own
// (e2e/streams.ts), so the seeded streams are left alone.

let years: StreamYear[] = []

test.afterEach(async () => {
  await Promise.all(years.map((each) => each.done()))
  years = []
})

async function signIn(page: Page, person: FixtureStaff) {
  await page.context().clearCookies()
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

test("a child no stream can take can't pay until the Manager opens a stream, and the payment then places him", async ({ page }) => {
  const fixture = await streamYear()
  years.push(fixture)
  const { year, className } = fixture

  // One stream, for girls, with one seat, taken by a girl who paid yesterday.
  await open(year, className, "A", "Girls", 1)
  const seated = await pupil(year, className, "Girl")
  await payDeposit(seated.id, yesterday)
  const boy = await pupil(year, className, "Boy")

  // The Accountant can't record his school fee, and asks for a stream.
  await signIn(page, ACCOUNTANT)
  await page.goto(leadUrl(boy.id, "School fee"))
  const section = page.getByRole("region", { name: "School fee" })
  await expect(section).toContainText(
    `No stream can take him yet. ${className} A (Girls) is for girls. A new ${className} stream for boys must be opened before his school fee can be recorded.`,
  )
  await expect(section).toContainText("The interview fee can still be recorded while the streams are full.")
  await expect(section.getByRole("button", { name: "Record payment" })).toHaveCount(0)
  await section.getByRole("button", { name: "Send a request to open a new stream" }).click()
  await expect(section.getByRole("button", { name: "Request sent" })).toBeDisabled()

  // The Manager sees the full stream and opens a stream for boys.
  await signIn(page, MANAGER)
  await expect(page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Seats", exact: true })).toHaveAttribute("href", "/staff/seats")
  await page.goto(`/staff/seats?year=${year}`)
  await expect(page.getByRole("heading", { level: 1, name: "Seats" })).toBeVisible()
  const streams = page.getByRole("list", { name: `${className} streams` }).getByRole("listitem")
  await expect(streams).toHaveCount(1)
  await expect(streams.first()).toContainText(`${className} A`)
  await expect(streams.first()).toContainText("Full")
  await expect(streams.first()).toContainText("1 of 1")
  const main = page.getByRole("main")

  await main.getByRole("button", { name: `Open a new ${className} stream` }).click()
  const sheet = page.getByRole("dialog", { name: `Open a new ${className} stream` })
  await sheet.locator("label").filter({ has: page.getByRole("radio", { name: "Boys", exact: true }) }).click()
  await sheet.getByLabel("Label", { exact: true }).fill("B")
  await sheet.getByLabel("Seats", { exact: true }).fill("2")
  await sheet.getByRole("button", { name: "Open the stream" }).click()
  await expect(page.getByRole("status").filter({ hasText: `${className} B (Boys) is open with 2 seats.` })).toBeVisible()
  await expect(streams).toHaveCount(2)
  await expect(streams.nth(1)).toContainText(`${className} B`)
  await expect(streams.nth(1)).toContainText("2 empty")

  // The payment now goes through, and places him in the new stream.
  await signIn(page, ACCOUNTANT)
  await page.goto(leadUrl(boy.id, "School fee"))
  await expect(section).toContainText(
    `His seat will be in ${className} B (Boys), the first stream for boys with a free seat. A seat is booked once the deposit is paid.`,
  )
  await section.getByRole("button", { name: "Record payment" }).click()
  const form = page.getByRole("form", { name: "Record payment" })
  await chooseOption(form.getByLabel("Payment type"), "Initial deposit")
  await form.getByLabel("Amount (TZS)").fill("300,000")
  await form.getByRole("button", { name: "Review payment" }).click()
  const review = page.getByRole("region", { name: "Review payment" })
  await expect(review.getByRole("alert", { name: "Class full" })).toHaveCount(0)
  await review.getByRole("button", { name: "Confirm payment" }).click()
  await expect(section.getByRole("status")).toHaveText(`Deposit recorded. Placed automatically in ${className} B (Boys).`)
})
