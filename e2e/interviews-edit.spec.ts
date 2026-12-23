import { randomInt } from "node:crypto"
import { readFile } from "node:fs/promises"

import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadInterviews, registerForInterview } from "@/lib/services/interviews"
import { saveLeadCells } from "@/lib/services/lead-cells"
import { createLead, getLead } from "@/lib/services/leads"

import { signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Edit mode on the Interviews table (#799): a few cells changed, kept over a
// reload, then saved while a colleague has changed one of them meanwhile. That
// cell is refused with who changed it and stays a change; the others save.

const today = tanzaniaToday()
const year = Number(today.slice(0, 4)) + 1
const letters = (count: number) => Array.from({ length: count }, () => String.fromCharCode(97 + randomInt(26))).join("")

async function registeredLead(studentName: string) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: { contact: { fullName: "Edit Parent", relationship: "Mother", phone: `06${String(randomInt(0, 1e8)).padStart(8, "0")}` } },
    student: { fullName: studentName, className: "STD 4", enrollmentYear: year, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return { leadId: created.data.leadId, interviewId: registered.data.interviewId, name: studentName }
}

test("changes wait over a reload; Save keeps a colleague's newer value and saves the rest", async ({ page }) => {
  const tag = letters(8)
  const a = await registeredLead(`Edit ${tag} Amina`)
  const b = await registeredLead(`Edit ${tag} Baraka`)
  const cell = (row: { interviewId: string }, key: string) => page.locator(`tr[data-row="${row.interviewId}"] [data-cell="${key}"]`)
  const pop = (label: string, row: { name: string }) => page.getByRole("dialog", { name: new RegExp(`^${label} of ${row.name},`, "i") })

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/interviews?year=${year}&q=${tag}`)
  await expect(page.locator("tr[data-row]")).toHaveCount(2)
  await page.getByRole("button", { name: "Edit the table" }).click()

  await cell(a, "class").click()
  await pop("Class", a).getByRole("button", { name: "STD 5", exact: true }).click()
  await cell(b, "result").click()
  await pop("Result", b).getByRole("button", { name: "Passed", exact: true }).click()
  // A first result brings the interview date with it, and the score is asked for.
  await expect(cell(b, "score")).toContainText("Add the score.")
  await cell(b, "score").click()
  await page.getByRole("textbox", { name: new RegExp(`^Score of ${b.name},`, "i") }).fill("75")
  await page.keyboard.press("Enter")
  const bar = page.getByRole("region", { name: "Changes not saved" })
  await expect(bar).toContainText("4 changes")

  await page.reload()
  await expect(bar).toContainText("4 changes")
  await expect(cell(a, "class")).toContainText("STD 5")

  // A colleague moves A to STD 3 meanwhile.
  const other = await saveLeadCells(await signedIn(MANAGER), a.leadId, a.interviewId, [{ field: "class_name", from: "STD 4", to: "STD 3" }])
  if (!other.ok || other.data.cells.some((each) => each.outcome !== "saved")) throw new Error(`colleague's change failed: ${JSON.stringify(other)}`)

  await bar.getByRole("button", { name: "Save" }).click()
  const check = page.getByRole("dialog", { name: "Check your 4 changes" })
  await expect(check).toContainText(b.name, { ignoreCase: true })
  await check.getByRole("button", { name: "Save 4 changes" }).click()

  await expect(page.getByText("3 changes saved. 1 refused.")).toBeVisible({ timeout: 15_000 })
  await expect(cell(a, "class")).toContainText(/TEST M\. changed this at \d{2}:\d{2}\. It now says STD 3\./)
  await expect(bar).toContainText("1 change")
  await expect(bar.getByRole("button", { name: "Save" })).toBeDisabled()

  const lead = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!lead.ok) throw new Error(lead.error)
  expect(lead.data.className).toBe("STD 3")
  const interviews = await getLeadInterviews(await signedIn(ADMISSIONS), b.leadId)
  if (!interviews.ok) throw new Error(interviews.error)
  expect(interviews.data[0]).toMatchObject({ id: b.interviewId, result: "Passed", score: 75, interviewDate: today })

  // Changed again, the refused cell starts from the colleague's value and saves.
  await cell(a, "class").click()
  await pop("Class", a).getByRole("button", { name: "STD 6", exact: true }).click()
  await bar.getByRole("button", { name: "Save" }).click()
  const again = page.getByRole("dialog", { name: "Check your 1 change" })
  await expect(again).toContainText(/Class\s*STD 3\s*to\s*STD 6/)
  await again.getByRole("button", { name: "Save 1 change" }).click()
  await expect(page.getByText("1 change saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(bar).toHaveCount(0)
  const moved = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!moved.ok) throw new Error(moved.error)
  expect(moved.data.className).toBe("STD 6")
})

test("columns moved, widened and rows made taller stay over a reload; Default view puts them back", async ({ page }) => {
  const tag = letters(8)
  await registeredLead(`Arrange ${tag} Amina`)
  await registeredLead(`Arrange ${tag} Baraka`)
  const heading = (key: string) => page.locator(`thead [data-col="${key}"]`)
  const order = () => page.locator("thead [data-col]").evaluateAll((all) => all.map((each) => each.getAttribute("data-col")))
  const size = async () => {
    const [head, row] = await Promise.all([heading("class").boundingBox(), page.locator("tr[data-row]").first().boundingBox()])
    // Not drawn yet, as just after a reload: no size, so a poll asks again.
    return { width: Math.round(head?.width ?? 0), height: Math.round(row?.height ?? 0) }
  }
  const middle = async (locator: ReturnType<typeof heading>) => {
    const box = (await locator.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 })
    await page.mouse.up()
  }

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/interviews?year=${year}&q=${tag}`)
  await expect(page.locator("tr[data-row]")).toHaveCount(2)
  await page.getByRole("button", { name: "Edit the table" }).click()
  const first = await order()
  const before = await size()
  expect(before.width).toBeGreaterThan(0)
  expect(first.indexOf("boarding")).toBeGreaterThan(first.indexOf("class"))

  // Class one place to the right, then wider, then taller rows.
  const next = (await heading("boarding").boundingBox())!
  await drag(await middle(heading("class").locator(".kit-th-name")), { x: next.width, y: 0 })
  await expect.poll(async () => (await order()).indexOf("class")).toBe(first.indexOf("class") + 1)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  // Escape takes a drag back; letting go keeps it.
  const line = await middle(heading("class").locator("[data-width-line]"))
  await page.mouse.move(line.x, line.y)
  await page.mouse.down()
  await page.mouse.move(line.x + 40, line.y, { steps: 4 })
  await page.keyboard.press("Escape")
  await page.mouse.up()
  expect((await size()).width).toBe(before.width)
  await drag(line, { x: 60, y: 0 })
  await expect.poll(async () => (await size()).width).toBeGreaterThan(before.width)
  await drag(await middle(page.locator("tr[data-row]").first().locator("[data-row-line]").first()), { x: 0, y: 20 })
  await expect.poll(async () => (await size()).height).toBeGreaterThan(before.height)
  // Nothing about a student changed, so there is nothing to save.
  await expect(page.getByRole("region", { name: "Changes not saved" })).toHaveCount(0)

  const arranged = await order()
  const sized = await size()
  await page.reload()
  await expect.poll(order).toEqual(arranged)
  await expect.poll(size).toEqual(sized)

  await page.getByRole("button", { name: "Change view" }).click()
  await page.getByRole("button", { name: "Default view" }).click()
  await expect.poll(order).toEqual(first)
  await expect.poll(async () => (await size()).height).toBe(before.height)
})

test("the list exports to a file, and a file's changes go into edit mode for Save to check", async ({ page }) => {
  const tag = letters(8)
  const a = await registeredLead(`Files ${tag} Amina`)
  await registeredLead(`Files ${tag} Baraka`)
  const lead = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!lead.ok) throw new Error(lead.error)

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/interviews?year=${year}&q=${tag}`)
  await expect(page.locator("tr[data-row]")).toHaveCount(2)
  const more = async (item: string) => {
    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("dialog", { name: "More actions" }).getByRole("button", { name: item, exact: true }).click()
  }

  await more("Export")
  const sheet = page.getByRole("dialog", { name: "Export interviews" })
  await sheet.getByRole("radio", { name: "CSV" }).check({ force: true })
  const [download] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("button", { name: "Download", exact: true }).click()])
  expect(download.suggestedFilename()).toBe(`interviews-${year}.csv`)
  const lines = (await readFile(await download.path(), "utf8")).trim().split("\r\n")
  expect(lines).toHaveLength(3)
  expect(lines[0]).toContain("S/N,Student,Class")
  await expect(page.getByText(`Exported 2 interviews to interviews-${year}.csv.`)).toBeVisible()

  await more("Import")
  const load = page.getByRole("dialog", { name: "Import interviews" })
  const csv = `Admission Number,Class,Result,Score\r\n${lead.data.admissionNumber},STD 5,Passed,81\r\nNOBODY-1,STD 5,,\r\n`
  await load.locator('input[type="file"]').setInputFiles({ name: "changes.csv", mimeType: "text/csv", buffer: Buffer.from(csv) })
  await load.getByRole("button", { name: "Check the file" }).click()
  await expect(load).toContainText("No student with Admission Number NOBODY-1.")
  await load.getByRole("button", { name: /^Put / }).click()

  const cell = (key: string) => page.locator(`tr[data-row="${a.interviewId}"] [data-cell="${key}"]`)
  await expect(page.getByRole("region", { name: "Changes not saved" })).toContainText("4 changes")
  await expect(cell("class")).toContainText("STD 5")
  await expect(cell("score")).toContainText("81")
  // They wait quietly: nothing asks to save or leave.
  await expect(page.getByRole("button", { name: "Keep editing" })).toHaveCount(0)
  // Nothing is saved by the import itself.
  const after = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!after.ok) throw new Error(after.error)
  expect(after.data.className).toBe("STD 4")
})

test("a saved result goes back to No result yet after the question", async ({ page }) => {
  const tag = letters(8)
  const a = await registeredLead(`Reset ${tag} Amina`)
  const recorded = await saveLeadCells(await signedIn(ADMISSIONS), a.leadId, a.interviewId, [
    { field: "interviewed_on", from: null, to: today },
    { field: "result", from: null, to: "Passed" },
    { field: "score", from: null, to: 80 },
  ])
  if (!recorded.ok || recorded.data.cells.some((each) => each.outcome !== "saved")) throw new Error(`setup failed: ${JSON.stringify(recorded)}`)
  const cell = (key: string) => page.locator(`tr[data-row="${a.interviewId}"] [data-cell="${key}"]`)
  const chips = page.getByRole("dialog", { name: /^Result of / })
  const question = page.getByRole("alertdialog", { name: /already has a recorded result/ })
  const bar = page.getByRole("region", { name: "Changes not saved" })

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/interviews?year=${year}&q=${tag}`)
  await page.getByRole("button", { name: "Edit the table" }).click()

  // No keeps the result, and the keyboard is back on its cell.
  await cell("result").click()
  await chips.getByRole("button", { name: "No result yet" }).click()
  await expect(question.getByRole("button", { name: "No, don’t reset the result" })).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(question).toHaveCount(0)
  await expect(cell("result")).toBeFocused()
  await expect(cell("result")).toContainText("Passed")
  await expect(bar).toHaveCount(0)

  // Yes takes the date and score with it; a new pick brings them back.
  await cell("result").click()
  await chips.getByRole("button", { name: "No result yet" }).click()
  await question.getByRole("button", { name: "Yes, reset the result" }).click()
  await expect(cell("result")).toBeFocused()
  await expect(bar).toContainText("3 changes")
  await expect(cell("interviewed")).toContainText("Not yet")
  await cell("result").click()
  await chips.getByRole("button", { name: "Failed" }).click()
  await expect(cell("score")).toContainText("80%")
  await expect(bar).toContainText("1 change")

  await cell("result").click()
  await chips.getByRole("button", { name: "No result yet" }).click()
  await question.getByRole("button", { name: "Yes, reset the result" }).click()
  // A colleague corrects the score meanwhile: nothing is reset, and choosing it again starts from their value.
  const other = await saveLeadCells(await signedIn(MANAGER), a.leadId, a.interviewId, [{ field: "score", from: 80, to: 85 }])
  if (!other.ok || other.data.cells.some((each) => each.outcome !== "saved")) throw new Error(`colleague's change failed: ${JSON.stringify(other)}`)
  const saveAll = async () => {
    await bar.getByRole("button", { name: "Save" }).click()
    await page.getByRole("dialog", { name: "Check your 3 changes" }).getByRole("button", { name: "Save 3 changes" }).click()
  }
  await saveAll()
  await expect(cell("score")).toContainText("It now says 85%.", { timeout: 15_000 })
  await cell("result").click()
  await chips.getByRole("button", { name: "No result yet" }).click()
  await expect(cell("score")).not.toContainText("It now says")
  await saveAll()
  await expect(page.getByText("3 changes saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(cell("result")).toContainText("No result yet")

  const interviews = await getLeadInterviews(await signedIn(ADMISSIONS), a.leadId)
  if (!interviews.ok) throw new Error(interviews.error)
  expect(interviews.data[0]).toMatchObject({ result: null, score: null, interviewDate: null })
  const lead = await getLead(await signedIn(ADMISSIONS), a.leadId)
  if (!lead.ok) throw new Error(lead.error)
  expect(lead.data.status).toBe("Visited")
})
