import { randomUUID } from "node:crypto"

import { recordPayment } from "@/lib/services/school-fee-payments"

import { asSystem, signedIn } from "../tests/support/db"
import { ACCOUNTANT, MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"
import { open, payDeposit, pupil, streamYear, today, yesterday, type StreamYear } from "./streams"

// Children over the seats (#590, slice C2b; prototypes "Seat Map Build 2" v3
// and "Class Over Places" v3): the stream page draws them in an extra back
// row with an "Over by N" chip, and Seats and Reports count them. The test
// claims a year of its own (e2e/streams.ts). Every name is made up.
// Behaviour only; screenshots in the PR prove the look.

let years: StreamYear[] = []

test.afterEach(async () => {
  await Promise.all(years.map((each) => each.done()))
  years = []
})

test("a boy who pays when his stream is full sits over its seats, on the stream page, Seats and Reports", async ({ page }) => {
  const fixture = await streamYear()
  years.push(fixture)
  const { year, className } = fixture
  await open(year, className, "A", "Boys", 1)
  await payDeposit((await pupil(year, className, "Boy")).id, yesterday)
  // A second boy pays the deposit as the review showed it: over the seats.
  const over = await pupil(year, className, "Boy")
  const paid = await recordPayment(
    await signedIn(ACCOUNTANT),
    over.id,
    { type: "initial_deposit", amount: 300_000, paidOn: today },
    randomUUID(),
    { case: "over", loserLeadId: null },
  )
  if (!paid.ok) throw new Error(`payment failed: ${paid.error}`)
  const digits = await asSystem(async (sql) =>
    (await sql.query<{ n: string }>("select admission_number as n from public.leads where id = $1", [over.id])).rows[0].n.replace(/\D/g, ""),
  )

  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto(`/staff/seats?year=${year}`)
  const row = page.getByRole("list", { name: `${className} streams` }).getByRole("listitem").first()
  await expect(row).toContainText("Over by 1")
  await expect(row).toContainText("2 of 1")

  await row.getByRole("link", { name: `${className} A` }).click()
  await expect(page.getByRole("heading", { level: 1, name: `${className} A (Boys)` })).toBeVisible()
  await expect(page.getByText("Over by 1", { exact: true })).toBeVisible()
  await expect(page.getByText("Full", { exact: true })).toHaveCount(0)
  // The child over the seats sits after the caption, in the back row.
  const caption = page.getByText("Over the seats", { exact: true })
  await expect(caption).toBeVisible()
  const desk = page.getByRole("button", { name: `Booked, Admission Number ${digits}` })
  expect(await caption.evaluate((c, d) => Boolean(c.compareDocumentPosition(d!) & Node.DOCUMENT_POSITION_FOLLOWING), await desk.elementHandle())).toBe(true)

  await page.goto(`/staff/reports?seats_year=${year}`)
  const table = page.getByRole("table", { name: "Seats in each stream" })
  await expect(table.getByRole("columnheader", { name: "Over" })).toBeVisible()
  // The Over cell itself, the row's last.
  await expect(table.getByRole("row", { name: new RegExp(`^${className} A\\b`) }).getByRole("cell").last()).toHaveText("1")
})
