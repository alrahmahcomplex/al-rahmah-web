import { type Locator, type Page } from "@playwright/test"

import { axeProblems, settled } from "./axe"
import { openPart } from "./design"
import { choiceList, chooseOption, dayFirst } from "./kit-parts"
import { expect, test } from "./staff-test"

// The kit's form parts on their pages of the design site (#358): the
// prototype's card "Form parts on the student's record" (version 18), its
// "See them in a sheet", and the choice list inside a popover. The card is
// one plain form whose parts are all uncontrolled, so each test reads what it
// would post.

// Staff are in Tanzania, and the part's page takes Tanzania's date in the browser: the device's
// today matches it at any hour. The block behind UTC sets its own zone.
test.use({ timezoneId: "Africa/Dar_es_Salaam" })

const WRONG_DATE = "Type the date as day/month/year, for example 25/09/2026."
const WRONG_TIME = "Type the time as hours:minutes, for example 14:30."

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

/** The device's own today, as "YYYY-MM-DD" and "DD/MM/YYYY". */
const deviceToday = (page: Page) =>
  page.evaluate(() => {
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, "0")
    return { iso: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, shown: `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}` }
  })

test.describe("the choice list", () => {
  test("its empty field says the placeholder, and it posts the chosen value", async ({ page }) => {
    const card = await openKit(page)
    const list = card.getByRole("combobox", { name: "Payment type" })
    await expect(list).toHaveText("Payment type")
    expect((await posted(card)).payment_type).toBe("")

    await list.click()
    const popup = choiceList(page)
    await expect(popup.getByRole("option")).toHaveText(["Full payment", "Initial deposit", "First instalment", "Second instalment", "Third instalment"])
    // The placeholder is the quiet heading, not an item.
    await expect(page.locator(".kit-sel-head")).toHaveText("Payment type")
    await popup.getByRole("option", { name: "First instalment" }).click()
    await expect(list).toHaveText("First instalment")
    expect((await posted(card)).payment_type).toBe("First instalment")

    await list.click()
    const chosen = popup.getByRole("option", { name: "First instalment" })
    await expect(chosen).toHaveAttribute("aria-selected", "true")
    await page.keyboard.press("Escape")
  })

  test("answers the keyboard: arrows, Home, End, type-ahead, Enter and Space", async ({ page }) => {
    const card = await openKit(page)
    const list = card.getByRole("combobox", { name: "Payment type" })
    await list.focus()
    await page.keyboard.press("ArrowDown")
    const popup = choiceList(page)
    await expect(popup).toBeVisible()
    const active = popup.locator("[data-highlighted]")
    await expect(active).toHaveText("Full payment")
    await page.keyboard.press("ArrowDown")
    await expect(active).toHaveText("Initial deposit")
    await page.keyboard.press("End")
    await expect(active).toHaveText("Third instalment")
    await page.keyboard.press("Home")
    await expect(active).toHaveText("Full payment")
    await page.keyboard.type("s")
    await expect(active).toHaveText("Second instalment")
    await page.keyboard.press("Enter")
    await expect(popup).toBeHidden()
    await expect(list).toBeFocused()
    await expect(list).toHaveText("Second instalment")

    await page.keyboard.press(" ")
    await expect(popup).toBeVisible()
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press(" ")
    await expect(list).toHaveText("First instalment")
    expect((await posted(card)).payment_type).toBe("First instalment")
  })

  test("in a sheet, Escape closes the list and leaves the sheet open", async ({ page }) => {
    await openKit(page)
    await page.getByRole("button", { name: "See them in a sheet" }).click()
    const sheet = page.getByRole("dialog", { name: "Decline Yusuf Ali Hassan" })
    await settled(sheet)
    const reason = sheet.getByRole("combobox", { name: "Reason" })
    await reason.click()
    await expect(choiceList(page)).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(choiceList(page)).toBeHidden()
    await expect(sheet).toBeVisible()
    await expect(reason).toBeFocused()

    // Continue with no reason marks the list; choosing one clears it.
    await sheet.getByRole("button", { name: "Continue" }).click()
    await expect(reason).toHaveAttribute("aria-invalid", "true")
    await expect(reason).toBeFocused()
    await reason.click()
    await choiceList(page).getByRole("option", { name: "Other" }).click()
    await expect(reason).not.toHaveAttribute("aria-invalid", "true")
    await expect(sheet.getByText("Required for Other.")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
  })

  test("in a popover, Escape closes the list first, then the popover", async ({ page }) => {
    const card = await openPart(page, "popover-list")
    const filter = card.getByRole("button", { name: "Filter Visited applicants" })
    await filter.click()
    const pop = page.getByRole("dialog", { name: "Visited applicants" })
    await expect(pop).toBeVisible()
    const period = pop.getByRole("combobox", { name: "Period" })
    await expect(period).toHaveText(/^Period\s*All time$/)
    await period.click()
    await expect(choiceList(page).getByRole("option")).toHaveText(["All time", "Date", "Week", "Month", "Year"])
    await choiceList(page).getByRole("option", { name: "Week" }).click()
    await expect(period).toHaveText(/^Period\s*Week$/)
    // The filter is on: the button keeps its name and shows its on state.
    await expect(filter).toHaveAttribute("data-on", "")

    await period.click()
    await expect(choiceList(page)).toBeVisible()
    await choiceList(page).getByRole("option", { name: "All time" }).click()
    await expect(period).toHaveText(/^Period\s*All time$/)
    await expect(filter).not.toHaveAttribute("data-on")

    await period.click()
    await expect(choiceList(page).getByRole("option", { name: "All time" })).toHaveAttribute("aria-selected", "true")
    await page.keyboard.press("Escape")
    await expect(choiceList(page)).toBeHidden()
    await expect(pop).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(pop).toBeHidden()
    await expect(filter).toBeFocused()
  })
})

test("the year chip opens the years with their counts and shows the one picked", async ({ page }) => {
  const card = await openPart(page, "year-chip")
  const chip = card.getByRole("combobox", { name: "Admission year" })
  await expect(chip).toHaveText("2027")
  await chip.click()
  await expect(choiceList(page).getByRole("option")).toHaveText([/^2027\s*now · 14 students$/, /^2026\s*9 students$/])
  await choiceList(page).getByRole("option", { name: /^2026/ }).click()
  await expect(chip).toHaveText("2026")
  await expect(card.getByText("Showing 2026.")).toBeVisible()
})

test("the empty string is a real choice: Anyone is shown, picked, posted and drawn as chosen", async ({ page }) => {
  const card = await openPart(page, "popover-list")
  const form = card.locator('form[data-kit-form="who"]')
  const actor = () => form.evaluate((el: HTMLFormElement) => new FormData(el).get("actor"))
  const who = card.getByRole("combobox", { name: "Who" })
  await expect(who).toHaveText(/^Who\s*Anyone$/)
  await expect(who).not.toHaveAttribute("data-empty")
  expect(await actor()).toBe("")

  await chooseOption(who, "System")
  await expect(who).toHaveText(/^Who\s*System$/)
  expect(await actor()).toBe("system")

  await who.click()
  const anyone = choiceList(page).getByRole("option", { name: "Anyone" })
  await anyone.click()
  await expect(who).toHaveText(/^Who\s*Anyone$/)
  expect(await actor()).toBe("")
  await who.click()
  await expect(anyone).toHaveAttribute("aria-selected", "true")
  await expect(choiceList(page).getByRole("option", { name: "System" })).toHaveAttribute("aria-selected", "false")
  await page.keyboard.press("Escape")
})

test.describe("the date field", () => {
  test("reads the day first, tidies it, refuses an impossible date and posts YYYY-MM-DD", async ({ page }) => {
    const card = await openKit(page)
    const date = card.getByLabel("Paid on")
    await expect(date).toHaveAttribute("placeholder", "DD/MM/YYYY")

    await date.fill("5/9/2026")
    await date.blur()
    await expect(date).toHaveValue("05/09/2026")
    expect((await posted(card)).paid_on).toBe("2026-09-05")

    // A pasted year-first date is read and tidied too.
    await date.fill("2027-01-11")
    await date.blur()
    await expect(date).toHaveValue("11/01/2027")
    expect((await posted(card)).paid_on).toBe("2027-01-11")

    await date.fill("31/02/2026")
    // Never posted as "no date".
    expect((await posted(card)).paid_on).toBe("unreadable:31/02/2026")
    await date.blur()
    await expect(card.getByRole("alert").filter({ hasText: WRONG_DATE })).toBeVisible()
    await expect(date).toHaveAttribute("aria-invalid", "true")
    // Typing again clears the message.
    await date.fill("25/09/2026")
    await expect(card.getByText(WRONG_DATE)).toHaveCount(0)
    await expect(date).not.toHaveAttribute("aria-invalid", "true")
    // A typed date outside the bounds is submitted as typed; the server refuses it.
    await date.blur()
    expect((await posted(card)).paid_on).toBe("2026-09-25")
  })

  test("its calendar greys out the days after today, picks with the keyboard and offers Today", async ({ page }) => {
    const card = await openKit(page)
    const today = await deviceToday(page)
    const date = card.getByLabel("Paid on")
    const open = card.getByRole("button", { name: "Open the calendar" }).first()
    await open.click()
    const cal = page.getByRole("dialog", { name: "Choose a date" })
    await expect(cal).toBeVisible()

    // Today has focus and is marked; the next month cannot be reached; days after today cannot be picked.
    const todayButton = cal.locator(`button[data-day="${today.iso}"]`)
    await expect(todayButton).toBeFocused()
    await expect(todayButton).toHaveAttribute("aria-current", "date")
    await expect(cal.getByRole("button", { name: "Next month" })).toBeDisabled()
    const later = cal.locator(".kit-cal-off .kit-cal-day").first()
    if (await later.count()) await expect(later).toBeDisabled()

    // Back a week with the keyboard, then Enter.
    await page.keyboard.press("ArrowUp")
    await page.keyboard.press("Enter")
    await expect(cal).toBeHidden()
    const weekAgo = await page.evaluate(() => {
      const d = new Date()
      d.setDate(d.getDate() - 7)
      const p = (n: number) => String(n).padStart(2, "0")
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    })
    expect((await posted(card)).paid_on).toBe(weekAgo)

    await open.click()
    await expect(cal.locator(`button[data-day="${weekAgo}"]`)).toBeFocused()
    // PageUp moves a month back.
    const shownMonth = (await cal.locator(".kit-cal-title").textContent())!
    await page.keyboard.press("PageUp")
    await expect(cal.locator(".kit-cal-title")).not.toHaveText(shownMonth)
    await cal.getByRole("button", { name: "Today" }).click()
    await expect(date).toHaveValue(today.shown)
    expect((await posted(card)).paid_on).toBe(today.iso)
  })

  test("the date with a time tidies the time and posts the datetime-local format", async ({ page }) => {
    const card = await openKit(page)
    const today = await deviceToday(page)
    const group = card.getByRole("group", { name: "When" })
    await expect(group.getByLabel("When", { exact: true })).toHaveValue(today.shown)
    const time = group.getByLabel("Time, 24-hour clock")
    await expect(time).toHaveValue("14:30")
    expect((await posted(card)).contacted_at).toBe(`${today.iso}T14:30`)

    await time.fill("930")
    await time.blur()
    await expect(time).toHaveValue("09:30")
    expect((await posted(card)).contacted_at).toBe(`${today.iso}T09:30`)

    await time.fill("25:00")
    await time.blur()
    await expect(card.getByRole("alert").filter({ hasText: WRONG_TIME })).toBeVisible()
    await expect(time).toHaveAttribute("aria-invalid", "true")
    expect((await posted(card)).contacted_at).toBe(`unreadable:${today.shown}T25:00`)
  })

  test("a form with an unreadable date does not submit, shows the part's own line and no browser bubble", async ({ page }) => {
    const card = await openKit(page)
    const form = card.locator("form[data-kit-form]")
    await form.evaluate((el: HTMLFormElement) => {
      el.dataset.submits = "0"
      el.addEventListener("submit", () => (el.dataset.submits = String(Number(el.dataset.submits) + 1)))
    })
    // The required list has its answer, so only the date can hold the form back.
    await chooseOption(card.getByRole("combobox", { name: "Payment type" }), "Full payment")
    const date = card.getByLabel("Paid on")
    await date.fill("31/02/2026")
    let bubble = false
    page.on("dialog", () => (bubble = true))
    await form.evaluate((el: HTMLFormElement) => el.requestSubmit())
    await expect(form).toHaveAttribute("data-submits", "0")
    await expect(date).toBeFocused()
    await expect(card.getByRole("alert").filter({ hasText: WRONG_DATE })).toBeVisible()
    expect(await date.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe(WRONG_DATE)
    expect(bubble).toBe(false)

    // A real date: the form submits.
    await date.fill(dayFirst("2026-11-02"))
    await form.evaluate((el: HTMLFormElement) => el.requestSubmit())
    await expect(form).toHaveAttribute("data-submits", "1")
    expect((await posted(card)).paid_on).toBe("2026-11-02")
  })

  test("a required date left empty holds the form with the browser's own required message, not the part's sentence", async ({ page }) => {
    const card = await openKit(page)
    const form = card.locator("form[data-kit-form]")
    await form.evaluate((el: HTMLFormElement) => {
      el.dataset.submits = "0"
      el.addEventListener("submit", () => (el.dataset.submits = String(Number(el.dataset.submits) + 1)))
    })
    await chooseOption(card.getByRole("combobox", { name: "Payment type" }), "Full payment")
    const date = card.getByLabel("Paid on")
    await expect(date).toHaveAttribute("required", "")
    await expect(date).toHaveValue("")
    // The browser's own message, in its own words (the part adds none for "empty").
    const native = await page.evaluate(() => {
      const probe = document.createElement("input")
      probe.required = true
      return probe.validationMessage
    })
    expect(await date.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe(native)
    // The browser's check runs and is not cancelled: the invalid event reaches it.
    const cancelled = date.evaluate(
      (el: HTMLInputElement) => new Promise<boolean>((resolve) => el.addEventListener("invalid", (event) => setTimeout(() => resolve(event.defaultPrevented)), { once: true })),
    )
    await form.evaluate((el: HTMLFormElement) => el.requestSubmit())
    expect(await cancelled).toBe(false)
    await expect(form).toHaveAttribute("data-submits", "0")
    await expect(date).toBeFocused()
    await expect(card.getByText(WRONG_DATE)).toHaveCount(0)
  })
})

// A device behind UTC: no date may move by a day, across a month end either.
test("a required list with nothing chosen holds the form, takes the invalid look and focus, and clears on a choice, at 1280px and 390px", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const card = await openKit(page)
    const form = card.locator("form[data-kit-form]")
    await form.evaluate((el: HTMLFormElement) => {
      el.dataset.submits = "0"
      el.addEventListener("submit", () => (el.dataset.submits = String(Number(el.dataset.submits) + 1)))
    })
    // The required date further down has its answer, so the list is the only field holding the form.
    await card.getByLabel("Paid on").fill(dayFirst("2026-11-02"))
    const list = card.getByRole("combobox", { name: "Payment type" })
    await expect(list).toHaveAttribute("aria-required", "true")
    // The validity sits on the list's posted input, in the browser's own words for a missing value.
    const hidden = form.locator('input[name="payment_type"]')
    expect(await hidden.evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true)
    expect(await hidden.evaluate((el: HTMLInputElement) => el.validationMessage)).not.toBe("")
    await expect(list).not.toHaveAttribute("aria-invalid")
    await form.evaluate((el: HTMLFormElement) => el.requestSubmit())
    await expect(form).toHaveAttribute("data-submits", "0")
    await expect(list).toBeFocused()
    // As the prototype: the Alert Red line and soft red ring, announced as invalid and required. No sentence.
    await expect(list).toHaveAttribute("aria-invalid", "true")
    await expect(list).toHaveAttribute("aria-required", "true")
    await expect(card.getByRole("alert")).toHaveCount(0)

    await chooseOption(list, "Initial deposit")
    expect(await hidden.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(true)
    await expect(list).not.toHaveAttribute("aria-invalid")
  }
})

/**
 * The grey words an empty date box shows a person: the name drawn in the placeholder's place, which
 * stands in for the placeholder, else the placeholder while it shows; "" once the box holds text.
 * A drawn name must be silent (an empty alternative text), so a screen reader hears it only from the label.
 */
const greyWords = (input: Locator) =>
  input.evaluate((el: HTMLInputElement) => {
    const drawn = getComputedStyle(el.parentElement as Element, "::before").content
    if (drawn !== "none" && drawn !== "normal") {
      const silent = /^"([^"]*)" \/ ""$/.exec(drawn)
      return silent ? silent[1] : `spoken: ${drawn}`
    }
    return el.matches(":placeholder-shown") ? el.placeholder : ""
  })

test("on a phone, an empty named date shows its name as its grey words until a date is typed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  const card = await openPart(page, "popover-list")
  const from = card.getByRole("form", { name: "Filter the audit" }).getByRole("textbox", { name: "From", exact: true })
  expect(await greyWords(from)).toBe("From")
  await from.pressSequentially("0")
  expect(await greyWords(from)).toBe("")
  await from.clear()
  expect(await greyWords(from)).toBe("From")
  // Wider, the name sits beside the box and the empty box shows "DD/MM/YYYY".
  await page.setViewportSize({ width: 1280, height: 900 })
  expect(await greyWords(from)).toBe("DD/MM/YYYY")

  // A plain date keeps "DD/MM/YYYY" on a phone.
  await page.setViewportSize({ width: 390, height: 900 })
  const table = await openPart(page, "field-table")
  const due = table.getByRole("textbox", { name: "First Due date", exact: true })
  await due.clear()
  expect(await greyWords(due)).toBe("DD/MM/YYYY")
})

test("in a plain GET form, an unreadable date stops the search and focus moves to the field from the clicked Apply", async ({ page }) => {
  const card = await openPart(page, "popover-list")
  const form = card.getByRole("form", { name: "Filter the audit" })
  const from = form.getByLabel("From")
  await from.fill("31/02/2026")
  const before = page.url()
  await form.getByRole("button", { name: "Apply" }).click()
  await expect(from).toBeFocused()
  await expect(form.getByRole("alert").filter({ hasText: WRONG_DATE })).toBeVisible()
  expect(page.url()).toBe(before)

  // A real date is sent as YYYY-MM-DD, with "" for Anyone.
  await from.fill(dayFirst("2026-11-02"))
  await form.getByRole("button", { name: "Apply" }).click()
  await expect(page).toHaveURL(/\/design\/parts\/popover-list\?from=2026-11-02&actor=$/)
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

test("the week calendar chooses a whole week, Monday to Sunday, with the keyboard", async ({ page }) => {
  const card = await openKit(page)
  const week = card.getByRole("group", { name: "Week" })
  const said = card.locator("[data-week]")
  const before = await said.getAttribute("data-week")
  expect(await week.locator(".kit-cal-band").count()).toBeGreaterThan(0)

  // Down a week from the focusable day, then Enter: the band moves to that week.
  await week.locator(".kit-cal-day[tabindex='0']").focus()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(said).not.toHaveAttribute("data-week", before!)
  const monday = (await said.getAttribute("data-week"))!
  expect(new Date(`${monday}T12:00:00Z`).getUTCDay()).toBe(1)
  await expect(said).toHaveText(/^Chosen: \d+ \w{3} to \d+ \w{3} \d{4}$/)
  const band = week.locator(".kit-cal-band .kit-cal-day")
  // The chosen week is said, not only drawn: its seven days are pressed.
  await expect(week.locator("button[aria-pressed=true]")).toHaveCount(await band.count())
  expect(await band.count()).toBeGreaterThan(0)

})

test("tick boxes post with their form and the whole row toggles; a switch is role=switch", async ({ page }) => {
  const card = await openKit(page)
  const pre = card.getByRole("checkbox", { name: "Pre-Form One programme" })
  await expect(pre).toHaveAccessibleDescription(/Its fee is charged on its own/)
  expect(await posted(card)).toMatchObject({ has_sibling: "on" })
  expect((await posted(card)).pre_form_one).toBeUndefined()
  await card.getByText("Pre-Form One programme").click()
  await expect(pre).toBeChecked()
  expect((await posted(card)).pre_form_one).toBe("on")
  await pre.press("Space")
  await expect(pre).not.toBeChecked()

  const off = card.getByRole("switch", { name: "Example switch, off" })
  await expect(off).not.toBeChecked()
  await off.click()
  await expect(off).toBeChecked()
  await expect(card.getByRole("switch", { name: "Example switch, on" })).toBeChecked()
})

test("the fold-open section opens and closes, and closed content is out of the tab order", async ({ page }) => {
  const card = await openKit(page)
  const history = card.getByRole("button", { name: "History" })
  await expect(history).toHaveAttribute("aria-expanded", "false")
  await expect(card.getByText("No changes yet.")).toBeHidden()
  await history.click()
  await expect(history).toHaveAttribute("aria-expanded", "true")
  await expect(card.getByText("No changes yet.")).toBeVisible()
  await history.click()
  await expect(card.getByText("No changes yet.")).toBeHidden()

  const more = card.getByRole("button", { name: "More options" })
  const panel = page.locator(`#${await more.getAttribute("aria-controls")}`)
  await expect(panel.getByLabel("Ends on")).toBeHidden()
  await more.focus()
  await page.keyboard.press("Tab")
  await expect(panel.getByLabel("Ends on")).not.toBeFocused()
  await more.click()
  await expect(more).toHaveAttribute("aria-expanded", "true")
  await more.focus()
  await page.keyboard.press("Tab")
  await expect(panel.getByLabel("Ends on")).toBeFocused()
})

test("the file area shows the chosen file's name and posts the file", async ({ page }) => {
  const card = await openKit(page)
  await expect(card.getByText("Drop the CSV here or choose a file")).toBeVisible()
  await card.getByLabel("CSV file").setInputFiles({ name: "agents-example.csv", mimeType: "text/csv", buffer: Buffer.from("name,phone\n") })
  await expect(card.locator(".kit-file-t")).toHaveText("agents-example.csv")
  expect((await posted(card)).file).toBe("file:agents-example.csv")
  await expect(card.getByRole("button", { name: "Choose file" })).toBeVisible()
})

test("tabs are links; the current one is marked", async ({ page }) => {
  const card = await openKit(page)
  const nav = card.getByRole("navigation", { name: "Student record sections" })
  await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page")
  await nav.getByRole("link", { name: "Interview" }).click()
  await expect(page).toHaveURL(/\/design\/parts\/form-parts\?tab=interview$/)
  const interview = nav.getByRole("link", { name: "Interview" })
  await expect(interview).toHaveAttribute("aria-current", "page")
  await expect(card.getByText("Showing: Interview")).toBeVisible()
  await expect(nav.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current", "page")
})

test("the filter button keeps its name and shows its on state", async ({ page }) => {
  const card = await openKit(page)
  const [off, on] = await card.getByRole("button", { name: "Filter Visited applicants" }).all()
  await expect(on).toHaveAttribute("data-on", "")
  await expect(off).not.toHaveAttribute("data-on")
  await off.click()
  await expect(off).toHaveAttribute("data-on", "")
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
