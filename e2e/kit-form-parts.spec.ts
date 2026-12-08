import { type Locator, type Page } from "@playwright/test"

import { axeProblems, settled } from "./axe"
import { openPart } from "./design"
import { choiceList, dayFirst } from "./kit-parts"
import { expect, test } from "./staff-test"

// The kit's form parts on their pages of the design site (#358): the
// prototype's card "Form parts on the student's record" (version 18), its
// "See them in a sheet", and the choice list inside a popover. The card is
// one plain form whose parts are all uncontrolled, so each test reads what it
// would post.

// Staff are in Tanzania, and the part's page takes Tanzania's date in the browser: the device's
// today matches it at any hour. The block behind UTC sets its own zone.
test.use({ timezoneId: "Africa/Dar_es_Salaam" })

/** The card "Form parts on the student's record", on its part's page. */
const openKit = (page: Page) => openPart(page, "form-parts")

/** What the card's form would post, as the browser builds it. */
const posted = (card: Locator) =>
  card.locator("form[data-kit-form]").evaluate((form: HTMLFormElement) => {
    const data: Record<string, string> = {}
    new FormData(form).forEach((value, key) => {
      data[key] = typeof value === "string" ? value : `file:${value.name}`
    })
    return data
  })

test.describe("in a time zone behind UTC", () => {
  test.use({ timezoneId: "America/Los_Angeles" })

  test("typed and picked dates post the same day", async ({ page }) => {
    const card = await openKit(page)
    await card.getByRole("button", { name: "More options" }).click()
    const ends = card.getByLabel("Ends on")
    await ends.fill(dayFirst("2026-10-31"))
    await ends.blur()
    expect((await posted(card)).ends_on).toBe("2026-10-31")

    await card.locator(".kit-dsc").getByRole("button", { name: "Open the calendar" }).click()
    const cal = page.getByRole("dialog", { name: "Choose a date" })
    await expect(cal.locator('button[data-day="2026-10-31"]')).toBeFocused()
    // The next day is in the next month.
    await page.keyboard.press("ArrowRight")
    await expect(cal.locator(".kit-cal-title")).toHaveText("November 2026")
    await page.keyboard.press("Enter")
    await expect(ends).toHaveValue("01/11/2026")
    expect((await posted(card)).ends_on).toBe("2026-11-01")
  })
})

// Axe scans run nightly (docs/agents/workflow.md, Axe scans): the card, then each popup open.
test("axe finds nothing in the form parts card or its open popups", { tag: "@nightly" }, async ({ page }) => {
  const card = await openKit(page)
  await card.getByRole("button", { name: "More options" }).click()
  await card.getByRole("button", { name: "History" }).click()
  expect(await axeProblems(page, `[data-kit-form="form-parts"]`)).toEqual([])

  await card.getByRole("combobox", { name: "Payment type" }).click()
  await expect(choiceList(page)).toBeVisible()
  expect(await axeProblems(page, ".kit-sel-pop[data-open]")).toEqual([])
  await page.keyboard.press("Escape")

  await card.getByRole("button", { name: "Open the calendar" }).first().click()
  await expect(page.getByRole("dialog", { name: "Choose a date" })).toBeVisible()
  expect(await axeProblems(page, ".kit-cal-pop")).toEqual([])
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: "See them in a sheet" }).click()
  const sheet = page.getByRole("dialog", { name: "Decline Yusuf Ali Hassan" })
  await settled(sheet)
  await sheet.getByRole("combobox", { name: "Reason" }).click()
  await expect(choiceList(page)).toBeVisible()
  expect(await axeProblems(page, ".kit-sel-pop[data-open]")).toEqual([])
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")

  const pc = await openPart(page, "popover-list")
  await pc.getByRole("button", { name: "Filter Visited applicants" }).click()
  await page.getByRole("dialog", { name: "Visited applicants" }).getByRole("combobox", { name: "Period" }).click()
  await expect(choiceList(page)).toBeVisible()
  expect(await axeProblems(page, ".kit-sel-pop[data-open]")).toEqual([])
})
