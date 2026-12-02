import { expect, test } from "./staff-test"

import { ACCOUNTANT } from "../tests/support/fixtures"

import { signInOnce } from "./log-in"
import { open, payDeposit, pupil, streamYear, yesterday, type StreamYear } from "./streams"

// The seat map (#581): Seats opens the class page, the class page opens the
// stream page, a desk opens its popover, and the share sheet shows the
// picture and the message in English or Kiswahili. The test claims a year
// of its own (e2e/streams.ts), so the seeded streams are left alone.
// Behaviour only; screenshots in the PR prove the look.

let years: StreamYear[] = []

test.afterEach(async () => {
  await Promise.all(years.map((each) => each.done()))
  years = []
})

test("Seats opens a class, the class opens a stream, a desk says who holds it, and the class can be shared", async ({ page }) => {
  const fixture = await streamYear()
  years.push(fixture)
  const { year, className } = fixture
  await open(year, className, "A", "Mixed", 5)
  const child = await pupil(year, className)
  await payDeposit(child.id, yesterday)

  await signInOnce(page, ACCOUNTANT.email, ACCOUNTANT.password)
  await page.goto(`/staff/seats?year=${year}`)
  const streams = page.getByRole("list", { name: `${className} streams` })
  await expect(streams.getByRole("listitem").first()).toContainText("4 empty")
  await expect(page.getByText(`1 of 5 seats filled · 1 stream`)).toBeVisible()

  // The class's title opens the class page.
  await page.getByRole("link", { name: className, exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: className })).toBeVisible()
  await expect(page.getByRole("list", { name: "Kinds of seat" }).getByRole("listitem")).toHaveText([
    /^4Empty/,
    /^0Occupied/,
    /^1Booked/,
    /^0Taken/,
    /^0Taken and locked/,
  ])

  // A stream's name opens the stream page.
  await page.getByRole("list", { name: `${className} streams` }).getByRole("link", { name: `${className} A` }).click()
  await expect(page.getByRole("heading", { level: 1, name: `${className} A` })).toBeVisible()
  await expect(page.getByRole("button", { name: "Empty seat" })).toHaveCount(4)

  // The booked desk is the first, and its popover names the child.
  const desk = page.getByRole("button", { name: /^Booked, Admission Number \d+$/ })
  await desk.click()
  const popover = page.getByRole("dialog", { name: new RegExp(child.name, "i") })
  await expect(popover).toContainText("New student")
  await expect(popover).toContainText("Booked")
  await expect(popover).toContainText("Paid TZS 300,000 of TZS")
  await expect(popover.getByRole("link", { name: "Open the application" })).toHaveAttribute("href", `/staff/applicants/${child.id}`)
  await page.keyboard.press("Escape")

  // The share sheet: the picture names no child, and the message speaks English or Kiswahili.
  await page.getByRole("button", { name: `Share ${className} A through WhatsApp` }).click()
  const sheet = page.getByRole("dialog", { name: `Share ${className} A` })
  const picture = sheet.getByRole("img", { name: `${className} A, 5 seats · 4 empty` })
  await expect(picture).toBeVisible()
  await expect(picture).not.toContainText(new RegExp(child.name, "i"))
  const message = sheet.getByRole("textbox", { name: "Message" })
  await expect(message).toHaveValue(new RegExp(`^Dear parents, here are the seats of ${className} A for ${year}`))
  await sheet.getByRole("button", { name: "Kiswahili" }).click()
  await expect(message).toHaveValue(/^Ndugu wazazi/)
  await expect(sheet.getByRole("img", { name: `${className} A, Nafasi 5 · 4 ziko wazi` })).toBeVisible()
  await sheet.getByRole("button", { name: "Cancel" }).click()
  await expect(sheet).toHaveCount(0)
})
