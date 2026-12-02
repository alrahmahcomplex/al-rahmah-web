import { type Locator, type Page } from "@playwright/test"

import { axeProblems, settled } from "./axe"
import { PARTS } from "../lib/design-site/catalog"
import { openPart } from "./design"
import { choiceList } from "./kit-parts"
import { expect, test } from "./staff-test"

// The kit's parts (#319): the prototype's Design system page rebuilt with
// components/kit, then the kit's other pieces. Each part's card is drawn
// alone on the part's own page of the design site (/design/parts/<id>),
// behind the site's password, in the shell (#322). Each test opens the page
// of the part it works; the page of every part on one screen is gone (30 Nov
// 2026).

// The cards of the prototype's Design system page, then the kit's other pieces: a part's id and its card's title.
const CARDS = [
  ["icons", "Icons: indigo at rest, the detail orange in use"],
  ["illustrations", "Illustrations"],
  ["colour", "Colour"],
  ["type", "Type"],
  ["buttons", "Buttons"],
  ["fields", "Fields"],
  ["selectors", "Selectors"],
  ["stepper", "Stepper: chip bar"],
  ["cards-chips", "Cards and chips"],
  ["summary-rows", "Summary rows"],
  ["page-header", "Page header"],
  ["filter-table", "Filter pills and table"],
  ["table", "Table"],
  ["list-row", "List row"],
  ["chips", "Chips"],
  ["note", "Note"],
  ["empty-state", "Empty state"],
  ["loading-state", "Loading state"],
  ["skeleton", "Skeleton"],
  ["task-finished", "Task card and finished state"],
  ["guided-form", "Guided form"],
  ["sheet", "Sheet"],
  ["side-sheet", "Side sheet"],
  ["popover", "Popover"],
  ["toast", "Toast"],
  ["finish", "Finish"],
] as const

test("the old address opens the design site, which asks for its password first", async ({ page }) => {
  await page.goto("/staff/kit")
  await expect(page).toHaveURL(/\/design$/)
  await expect(page.getByRole("heading", { name: "Design system", exact: true })).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Colour", exact: true })).toHaveCount(0)
})

test("a part's page sits on the stage of the new shell, and is not indexed", async ({ page }) => {
  await openPart(page, "colour")
  await expect(page).toHaveTitle("Colour · Al-Rahmah Complex")
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/)
  await expect(page.locator('[data-shell="new"]').getByRole("navigation", { name: "Design system" })).toBeVisible()
  // The swatches read their values from app/tokens.css.
  await expect(page.locator("main").getByText("#0900bb")).toBeVisible()
})

test("each card of the Design system page and each of the kit's other pieces is on its part's page", async ({ page }) => {
  // 26 pages, one after the other.
  test.slow()
  for (const [id, title] of CARDS) {
    const card = await openPart(page, id)
    await expect(card.getByRole("heading", { level: 2, name: title, exact: true }), id).toBeVisible()
  }
})

test("the controls answer: selectors, filter pills, chip buttons and the pending button", async ({ page }) => {
  // Seven parts, each on its own page.
  test.slow()
  const selectors = await openPart(page, "selectors")
  const tile = selectors.getByRole("button", { name: /FORM 1/ })
  await expect(tile).toHaveAttribute("aria-pressed", "true")
  await tile.click()
  await expect(tile).toHaveAttribute("aria-pressed", "false")
  await selectors.getByRole("radio", { name: "STD 6" }).focus()
  await page.keyboard.press("ArrowRight")
  await expect(selectors.getByRole("radio", { name: "STD 7" })).toBeChecked()

  const fields = await openPart(page, "fields")
  await expect(fields.getByRole("textbox", { name: "Example field with an error" })).toHaveAccessibleDescription("Type the full name, at least two names.")

  // The sections show the first applicant. (A row that opens its record with Enter is in the side sheet's tests.)
  const detail = await openPart(page, "sections-kv")
  await expect(detail).toContainText("DMSN-90001")

  const filtered = await openPart(page, "filter-table")
  await filtered.getByRole("button", { name: "Applied", exact: true }).click()
  await expect(filtered.getByRole("button", { name: "Applied", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(filtered.getByText("No applicant matches")).toBeVisible()
  await expect(filtered.getByRole("table", { name: "Applicants" })).toHaveCount(0)
  await filtered.getByRole("button", { name: "Clear" }).click()
  await expect(filtered.getByRole("table", { name: "Applicants" })).toBeVisible()

  const chips = await openPart(page, "chip-buttons")
  const deposit = chips.getByRole("group", { name: "What kind of payment is it?" }).getByRole("button", { name: "Initial deposit" })
  await deposit.click()
  await expect(deposit).toHaveAttribute("aria-pressed", "true")

  const states = await openPart(page, "button-states")
  await states.getByRole("button", { name: "Find the family" }).click()
  const pending = states.getByRole("button", { name: "Finding the family…" })
  await expect(pending).toHaveAttribute("aria-busy", "true")
  await expect(states.getByRole("button", { name: "Find the family" })).toBeVisible()

  // #348: a link drawn as a button, a disabled button and the bad note are shown too.
  await expect(states.getByRole("link", { name: "Open Applicants" })).toHaveAttribute("href", "/design/parts/button-states")
  await expect(states.getByRole("button", { name: "Continue" })).toBeDisabled()
  const note = await openPart(page, "note")
  await expect(note.getByText("The payment form could not open. Check your connection and try again.")).toBeVisible()
})

test("the link filter pills: each is a link to ?filter=, the current one is marked, and Back returns (#419)", async ({ page }) => {
  await openPart(page, "filter-table")
  const pills = page.getByRole("navigation", { name: "Filter by status, as links" })
  const pill = (name: string) => pills.getByRole("link", { name, exact: true })
  await expect(pill("All")).toHaveAttribute("aria-current", "page")

  await pill("Visited").click()
  await expect(page).toHaveURL(/\/design\/parts\/filter-table\?filter=Visited$/)
  await expect(pill("Visited")).toHaveAttribute("aria-current", "page")
  await expect(pill("All")).not.toHaveAttribute("aria-current")

  await page.goBack()
  await expect(page).toHaveURL(/\/design\/parts\/filter-table$/)
  await expect(pill("All")).toHaveAttribute("aria-current", "page")
})

for (const width of [1280, 390]) {
  test.describe(`every part's page at ${width}px`, () => {
    // A scan gives the same answer twice, and this one is long: no second run.
    test.describe.configure({ retries: 0 })

    test(`axe finds nothing but the accepted white-on-orange contrast on any part's page at ${width}px`, { tag: "@nightly" }, async ({ page }) => {
      // Every part of the catalogue, one page after the other. A page that
      // stalls fails in 30 seconds and names its part, well inside the run's time.
      test.setTimeout(8 * 60_000)
      page.setDefaultTimeout(30_000)
      page.setDefaultNavigationTimeout(30_000)
      await page.setViewportSize({ width, height: 900 })
      // Every page is read before the test fails, so one run names every finding.
      const found: Record<string, string[]> = {}
      for (const part of PARTS) {
        await openPart(page, part.id)
        // The guided form's first question fades in; mid-fade its colours are blended.
        if (part.id === "guided-form") await settled(page.locator(".kit-guided"))
        // A page that never comes to rest is a finding too, named by its part.
        const problems = await axeProblems(page).catch((error: unknown) => [`not scanned: ${String(error).split("\n").filter((line) => line.trim()).slice(0, 4).join(" | ")}`])
        if (problems.length > 0) found[part.id] = problems
      }
      // Soft, so the hovered rows below are still read when a page has a finding.
      expect.soft(found).toEqual({})

      // #380: quiet text on a hovered row's Lavender Chrome (the tinted boxes on Whisper, Chrome and Mist are in the scans above).
      const table = await openPart(page, "filter-table")
      await table.getByRole("row", { name: "Baraka Mfano" }).hover()
      expect(await axeProblems(page, ".kit-tr-open:hover")).toEqual([])
      const rows = await openPart(page, "list-row")
      await rows.locator("button.kit-row").first().hover()
      expect(await axeProblems(page, "button.kit-row:hover")).toEqual([])
      const selectors = await openPart(page, "selectors")
      await selectors.getByText("Not a sibling", { exact: true }).hover()
      expect(await axeProblems(page, ".gf-choice:hover")).toEqual([])
    })
  })

  test(`axe finds nothing in the open sheets and popover at ${width}px`, { tag: "@nightly" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const sheets = await openPart(page, "sheet")
    await sheets.getByRole("button", { name: "Review" }).first().click()
    await expect(page.getByRole("dialog", { name: "Sibling · 10%" })).toBeVisible()
    expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    const records = await openPart(page, "side-sheet")
    await records.getByRole("row", { name: "Zuhura Ali Mussa Khamis" }).click()
    const sheet = page.getByRole("dialog", { name: "Zuhura Ali Mussa Khamis" })
    await sheet.getByRole("button", { name: "Edit fee" }).click()
    await sheet.locator("label", { hasText: "Full fee" }).click()
    await expect(sheet.getByText("Before you save")).toBeVisible()
    expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    const popovers = await openPart(page, "popover")
    await popovers.getByRole("button", { name: "New requests" }).click()
    await expect(page.getByRole("dialog", { name: "New requests" })).toBeVisible()
    expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    // #414: a choice list with nothing chosen shows its placeholder as text, closed and open.
    await openPart(page, "form-parts")
    const empty = page.getByRole("combobox", { name: "Payment type" })
    await expect(empty).toHaveText(/Choose a type/)
    expect(await axeProblems(page, '[data-kit-form="form-parts"] .kit-sel[data-empty]')).toEqual([])
    await empty.click()
    await expect(choiceList(page)).toBeVisible()
    expect(await axeProblems(page, '[data-kit-form="form-parts"] .kit-sel[data-empty]')).toEqual([])
    expect(await axeProblems(page, ".kit-sel-pop")).toEqual([])
  })
}

/** Presses Tab, then Shift+Tab, and checks focus never leaves the overlay. */
async function tabStaysInside(page: Page, overlay: Locator, presses: number) {
  for (const key of ["Tab", "Shift+Tab"])
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press(key)
      // base-ui sends focus back in from a guard just past either end.
      await expect.poll(() => overlay.evaluate((el) => el.contains(document.activeElement)), `${key} ${i + 1}`).toBe(true)
    }
}

test("a centre sheet: focus on the title, Tab stays inside, Escape and Close return focus, a decision shows the toast", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const card = await openPart(page, "sheet")
  const review = card.getByRole("button", { name: "Review" }).first()

  await review.click()
  const sheet = page.getByRole("dialog", { name: "Sibling · 10%" })
  await expect(sheet).toHaveAccessibleDescription("Latifa Omari Juma Hassan")
  await expect(sheet.getByRole("heading", { name: "Sibling · 10%" })).toBeFocused()
  // Close, Grant and Refuse (and the body, only while it scrolls): Tab cycles through them and no further.
  await tabStaysInside(page, sheet, 6)
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(review).toBeFocused()

  await review.press("Enter")
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button", { name: "Close" }).click()
  await expect(sheet).toHaveCount(0)
  await expect(review).toBeFocused()

  await review.click()
  await sheet.getByRole("button", { name: "Grant the discount" }).click()
  await expect(sheet).toHaveCount(0)
  const toast = page.getByRole("status").filter({ hasText: "Granted for Latifa Omari Juma Hassan. The desk can see it now." })
  await expect(toast).toBeVisible()
  await expect(card.getByText("Granted", { exact: true })).toBeVisible()
  // It leaves on its own after 2.6s.
  await expect(toast).toHaveCount(0, { timeout: 5_000 })
})

// #375: the body takes focus only while it scrolls, so the keyboard can scroll a long one and skips one that fits.
test("a sheet's body is in the tab order only while it scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const sheets = await openPart(page, "sheet")
  await sheets.getByRole("button", { name: "Review" }).first().click()
  const review = page.getByRole("dialog", { name: "Sibling · 10%" })
  await expect(review.getByRole("heading", { name: "Sibling · 10%" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(review.getByRole("button", { name: "Close" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(review.getByRole("button", { name: "Grant the discount" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(review).toHaveCount(0)

  // On a phone the record's body is longer than the sheet: Tab reaches it, so the keyboard can scroll it.
  await page.setViewportSize({ width: 360, height: 640 })
  const records = await openPart(page, "side-sheet")
  await records.getByRole("row", { name: "Rehema Said Abdallah" }).click()
  const record = page.getByRole("dialog", { name: "Rehema Said Abdallah" })
  await expect(record.getByRole("heading", { name: "Rehema Said Abdallah" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(record.getByRole("button", { name: "Close" })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(record.locator(".kit-sheet-body")).toBeFocused()
})

// The sheet's rule on a filling card: a body of plain text that scrolls can be reached and scrolled with the keyboard.
test("a filling card's body is in the tab order only while it scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const card = await openPart(page, "scroll-bar")
  const body = card.locator(".kit-card-body")
  await expect(body).toHaveAttribute("tabindex", "0")
  await body.focus()
  await page.keyboard.press("End")
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)

  // Given room for the whole list, the body no longer scrolls and Tab skips it.
  await page.addStyleTag({ content: ".kp-scroll-demo { height: 1200px !important; }" })
  await expect(body).not.toHaveAttribute("tabindex")
})

test("a side sheet's inline editors: the fee with its reason, and the father's name", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 })
  const records = await openPart(page, "side-sheet")
  const row = records.getByRole("row", { name: "Zuhura Ali Mussa Khamis" })
  await row.click()
  const sheet = page.getByRole("dialog", { name: "Zuhura Ali Mussa Khamis" })
  await expect(sheet.getByRole("heading", { name: "Zuhura Ali Mussa Khamis" })).toBeFocused()

  // The fee editor: a preview of what changes, then the reason.
  await sheet.getByRole("button", { name: "Edit fee" }).click()
  await sheet.getByRole("button", { name: "Save the fee" }).click()
  await expect(sheet.getByRole("alert")).toHaveText("Choose the fee.")
  await sheet.locator("label", { hasText: "Full fee" }).click()
  await expect(sheet.getByText("Zuhura: TZS 1,620,000 becomes TZS 1,800,000.")).toBeVisible()
  await expect(sheet.getByText("Khalid: no change.")).toBeVisible()

  await sheet.getByRole("button", { name: "Save the fee" }).click()
  await expect(sheet.getByRole("alert")).toHaveText("Choose the reason.")
  await sheet.getByRole("button", { name: "Full-fee sibling did not enrol" }).click()
  await sheet.getByRole("button", { name: "Save the fee" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Fee saved. The change and its reason are in the audit log." })).toBeVisible()
  await expect(sheet.getByText("TZS 1,800,000")).toBeVisible()
  await expect(sheet.getByText("Full fee · edited by the Accountant on 11 Nov · Full-fee sibling did not enrol")).toBeVisible()

  // The father's name: the field takes focus, Cancel gives it back to Edit.
  const edit = sheet.getByRole("button", { name: "Edit", exact: true })
  await edit.click()
  const father = sheet.getByRole("textbox", { name: "Father’s full name" })
  await expect(father).toBeFocused()
  await expect(father).toHaveValue("Ali Mussa Khamis")
  await father.fill("Ali")
  await father.press("Enter")
  await expect(father).toHaveAccessibleDescription("Type the full name, at least two names.")
  await sheet.getByRole("button", { name: "Cancel" }).click()
  await expect(father).toHaveCount(0)
  await expect(edit).toBeFocused()
  // Saving gives focus back to Edit too.
  await edit.click()
  await father.fill("Ali Mussa Khamis Juma")
  await father.press("Enter")
  await expect(page.getByRole("status").filter({ hasText: "Father’s name saved. The sibling check runs again." })).toBeVisible()
  await expect(sheet.getByText("Ali Mussa Khamis Juma")).toBeVisible()
  await expect(edit).toBeFocused()

  await tabStaysInside(page, sheet, 12)
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(row).toBeFocused()
})

test("on a phone, the record sheet adds a Previous school inline and Record payment records the payment", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  const records = await openPart(page, "side-sheet")
  const row = records.getByRole("row", { name: "Rehema Said Abdallah" })
  await row.click()
  const record = page.getByRole("dialog", { name: "Rehema Said Abdallah" })
  // The keyboard works the same on a bottom sheet: title first, Tab stays inside, Escape returns focus.
  await expect(record.getByRole("heading", { name: "Rehema Said Abdallah" })).toBeFocused()
  await tabStaysInside(page, record, 10)
  await page.keyboard.press("Escape")
  await expect(record).toHaveCount(0)
  await expect(row).toBeFocused()
  await row.press("Enter")
  await expect(record).toBeVisible()

  // Previous school: Not known yet, added inline.
  await record.getByRole("button", { name: "Add", exact: true }).click()
  await record.getByRole("button", { name: "Save", exact: true }).click()
  await expect(record.getByRole("alert")).toHaveText("Type the school’s name.")
  await record.getByRole("textbox", { name: "School name" }).fill("Example Secondary School")
  await record.locator("label", { hasText: "Private" }).click()
  await record.getByRole("textbox", { name: "Find a region" }).fill("pw")
  await record.getByRole("button", { name: "Pwani" }).click()
  await record.getByRole("button", { name: "Save", exact: true }).click()
  await expect(record.getByText("Example Secondary School · Private · Pwani")).toBeVisible()

  // Record payment closes the record and opens the payment sheet.
  await record.getByRole("button", { name: "Record payment" }).click()
  const payment = page.getByRole("dialog", { name: "Record a payment" })
  await expect(payment).toBeVisible()
  await expect(record).toHaveCount(0)
  const review = payment.getByRole("button", { name: "Review payment" })
  await review.click()
  await expect(payment.getByRole("alert")).toHaveText("Choose the kind of payment.")
  await payment.getByRole("button", { name: "Initial deposit" }).click()
  await payment.getByRole("textbox", { name: "Amount in shillings" }).fill("600,000")
  await review.click()
  await expect(payment.getByText("TZS 2,000,000")).toBeVisible()
  await payment.getByRole("button", { name: "Confirm payment" }).click()
  await expect(payment).toHaveCount(0)
  await expect(page.getByRole("status").filter({ hasText: "Initial deposit recorded. Rehema is now Enrolled." })).toBeVisible()
})

test("the popovers: the bell's new requests and the account menu", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const card = await openPart(page, "popover")
  const bell = card.getByRole("button", { name: "New requests" })
  await expect(card.locator(".kp-pip")).toHaveText("2")

  await bell.press("Enter")
  const requests = page.getByRole("dialog", { name: "New requests" })
  await expect(requests).toBeVisible()
  await expect(bell).toHaveAttribute("aria-expanded", "true")
  // Opening it clears the pip.
  await expect(card.locator(".kp-pip")).toHaveCount(0)
  await expect(requests.getByRole("button", { name: /New discount request/ })).toBeVisible()
  // Tab never lands on something unseen: the screen-reader Close is out of the tab order.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab")
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? "")).not.toContain("sr-only")
  }
  await tabStaysInside(page, requests, 4)
  await page.keyboard.press("Escape")
  await expect(requests).toHaveCount(0)
  await expect(bell).toBeFocused()

  const me = card.getByRole("button", { name: "Rehema M. Admissions Manager" })
  await me.click()
  const account = page.getByRole("dialog", { name: "Rehema M." })
  await expect(account).toHaveAccessibleDescription("Admissions Manager")
  await account.getByRole("button", { name: "Sign out" }).click()
  await expect(account).toHaveCount(0)
  await expect(me).toBeFocused()
})

// #321: the guided form on a staff page, played with the prototype's registration questions.
async function answerNames(open: Locator, names: string[]) {
  const parts = ["First name", "Father’s name", "Last name"]
  for (const [i, name] of names.entries()) await open.getByRole("textbox", { name: parts[i], exact: true }).fill(name)
  await open.getByRole("button", { name: "Continue" }).click()
}
// A tile is a label around its hidden radio; clicking the label picks it.
const pick = (open: Locator, name: string) =>
  open
    .locator("label")
    .filter({ has: open.page().getByRole("radio", { name, exact: true }) })
    .click()

test("the guided form folds each answer, finishes its groups and ends on the finished screen", async ({ page }) => {
  // About 26 answers, each folding for 300 ms and scrolling the next question
  // into view twice (at once and 340 ms later). Every click waits for its
  // target to stop moving, so clicks alone take about 21 s of the run: 27 to
  // 32 s on CI against the 30 s default (#459). Three times the default.
  test.slow()
  await page.setViewportSize({ width: 1280, height: 900 })
  const card = await openPart(page, "guided-form")
  const open = card.locator(".gf-step.gf-open")
  const bar = card.locator(".gf-bar-row")
  const question = (name: string) => open.getByRole("heading", { level: 2, name })

  // Start over hosts the Peach Glow on hover; Back is a plain chevron. Pressed, it empties the form.
  const reset = bar.getByRole("button", { name: "Start over" })
  await expect(bar.locator(".gf-secname")).toHaveText("Students")
  await open.getByRole("textbox", { name: "First name", exact: true }).fill("Neema")
  await reset.click()
  await expect(open.getByRole("textbox", { name: "First name", exact: true })).toHaveValue("")

  await open.getByRole("button", { name: "Continue" }).click()
  await expect(open.getByRole("alert")).toHaveText("Type at least three names: the student’s own name, the father’s name and the last name.")

  // Keyboard only: Enter sends the names, and each new question takes focus as it opens.
  const parts = ["First name", "Father’s name", "Last name"]
  for (const [i, name] of ["Neema", "Juma", "Salim"].entries()) await open.getByRole("textbox", { name: parts[i], exact: true }).fill(name)
  await page.keyboard.press("Enter")
  await expect(question("Which class is Neema joining?")).toBeFocused()
  await expect(card.getByRole("heading", { level: 3, name: "Neema Juma Salim" })).toBeVisible()
  await expect(card.locator("[data-summary-sub]")).toHaveText("Father: Juma Salim")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Space")
  await expect(question("Will Neema be a day or a boarding student?")).toBeFocused()
  await pick(open, "Day")
  await expect(question("Is there another student?")).toBeFocused()
  await expect(card.getByText("DAY CARE", { exact: true }).first()).toBeVisible()

  // Change reopens an answer; answering it again folds it and returns to the open question.
  await card.getByRole("button", { name: "Change Class, Neema Juma Salim" }).click()
  await expect(question("Which class is Neema joining?")).toBeFocused()
  await pick(open, "STD 5")
  await expect(question("Is there another student?")).toBeFocused()
  await expect(card.locator(".gf-folded").filter({ hasText: "Class" })).toContainText("STD 5")

  // Back reopens the answer before.
  await bar.getByRole("button", { name: "Back" }).click()
  await expect(question("Will Neema be a day or a boarding student?")).toBeVisible()
  await pick(open, "Day")
  await expect(question("Is there another student?")).toBeVisible()

  // A second student gets its own heading and Remove; removing an answered one reads the toast.
  await open.getByRole("button", { name: "Yes, add a student" }).click()
  await expect(open.getByRole("textbox", { name: "First name", exact: true })).toBeFocused()
  await answerNames(open, ["Hamisi", "Juma", "Salim"])
  await pick(open, "FORM 1")
  await pick(open, "Boarding")
  await expect(card.getByRole("button", { name: /^Remove/ })).toHaveCount(2)
  await card.getByRole("button", { name: "Remove Hamisi Juma Salim" }).click()
  await expect(page.getByText("Student removed. Check the custodians again.")).toBeVisible()
  await expect(card.getByRole("button", { name: /^Remove/ })).toHaveCount(0)
  await expect(card.getByText("Hamisi Juma Salim")).toHaveCount(0)

  await open.getByRole("button", { name: "No, go to custodians" }).click()
  await expect(question("Is the father the main custodian of Neema?")).toBeFocused()
  // The first group closes into one bar with the tick, and its number cheers.
  await expect(bar.locator('[data-group="0"]')).toHaveClass(/gf-full/)
  await expect(bar.locator('[data-group="0"] .gf-gn')).toHaveAttribute("data-won", "true")
  await expect(bar.locator(".gf-secname")).toHaveText("Custodians")

  // Continue unfolds only once the question is complete; until then it is folded away and inert.
  const goReveal = open.locator(".kit-rv").filter({ has: page.getByRole("button", { name: "Continue" }) })
  await expect(goReveal).toHaveAttribute("inert")
  await pick(open, "Yes, the father")
  await open.getByRole("textbox", { name: "Custodian’s mobile number" }).fill("0712 345 678")
  await expect(goReveal).toHaveAttribute("data-open")
  await open.getByRole("button", { name: "Continue" }).click()
  await expect(card.getByText("Juma Salim · Father · 0712 345 678")).toBeVisible()

  // A student added after that is covered by a custodian answer of its own.
  await card.getByRole("button", { name: "Change Students on this form" }).click()
  await open.getByRole("button", { name: "Yes, add a student" }).click()
  await answerNames(open, ["Hamisi", "Juma", "Salim"])
  await pick(open, "FORM 1")
  await pick(open, "Boarding")
  await open.getByRole("button", { name: "No, go to custodians" }).click()
  await expect(question("Is the father the main custodian of Neema and Hamisi?")).toBeFocused()
  await pick(open, "Yes, the father")
  await open.getByRole("textbox", { name: "Custodian’s mobile number" }).fill("0712 345 678")
  await open.getByRole("button", { name: "Continue" }).click()

  await expect(question("Does the family have a Discount code?")).toBeFocused()
  await open.getByRole("button", { name: /NO CODE/ }).click()
  await expect(question("Register 2 students?")).toBeFocused()
  await open.getByRole("button", { name: "Register 2 students" }).click()
  // Once Register is pressed, the answers can't change on the way to the finished screen.
  // The click goes straight to Remove, whose handler refuses once Register is pressed: waiting
  // for the folding page to hold still can outlast the 950 ms before the finished screen, and
  // the cheer below with it (#459).
  await card.getByRole("button", { name: "Remove Hamisi Juma Salim" }).dispatchEvent("click")

  // The last group cheers before the Finished screen takes its place (950ms).
  await expect(bar.locator('[data-group="2"] .gf-gn.gf-cheer')).toHaveCount(1, { timeout: 800 })
  const done = card.getByRole("heading", { level: 2, name: "2 students registered" })
  await expect(done).toBeFocused()
  await expect(card.getByText("DMSN-90013")).toBeVisible()
  await expect(card.getByText("DMSN-90014")).toBeVisible()
  await expect(card.locator(".gf-bar-row")).toHaveCount(0)
  await expect(page.locator(".kit-cf")).toHaveCount(1)
  await expect(card.getByRole("link", { name: "Open Applicants" })).toHaveAttribute("href", "/staff/applicants")

  await card.getByRole("button", { name: "Register another family" }).click()
  await expect(open.getByRole("textbox", { name: "First name", exact: true })).toBeFocused()
})

test("under reduced motion the staff guided form can be answered to the end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 390, height: 844 })
  const card = await openPart(page, "guided-form")
  const open = card.locator(".gf-step.gf-open")
  await answerNames(open, ["Neema", "Juma", "Salim"])
  await expect(open.getByRole("heading", { name: "Which class is Neema joining?" })).toBeVisible()
  await pick(open, "STD 5")
  await pick(open, "Day")
  await open.getByRole("button", { name: "No, go to custodians" }).click()
  await pick(open, "Yes, the father")
  await open.getByRole("textbox", { name: "Custodian’s mobile number" }).fill("0712 345 678")
  await open.getByRole("button", { name: "Continue" }).click()
  await open.getByRole("button", { name: /NO CODE/ }).click()
  await open.getByRole("button", { name: "Register 1 student" }).click()
  await expect(card.getByRole("heading", { level: 2, name: "1 student registered" })).toBeFocused()
})

test("removing a student keeps the names being typed for another", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const card = await openPart(page, "guided-form")
  const open = card.locator(".gf-step.gf-open")
  await answerNames(open, ["Neema", "Juma", "Salim"])
  await pick(open, "STD 5")
  await pick(open, "Day")
  await open.getByRole("button", { name: "Yes, add a student" }).click()
  await open.getByRole("textbox", { name: "First name", exact: true }).fill("Hamisi")
  await card.getByRole("button", { name: "Remove Neema Juma Salim" }).click()
  await expect(open.getByRole("textbox", { name: "First name", exact: true })).toHaveValue("Hamisi")
})
