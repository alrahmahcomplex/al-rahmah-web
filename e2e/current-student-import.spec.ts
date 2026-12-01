import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"

import { type Download } from "@playwright/test"
import readXlsxFile from "read-excel-file/node"
import writeXlsxFile from "write-excel-file/node"

import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"

import { createThrowawayStaff } from "../tests/support/db"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"
import { open, streamYear } from "./streams"

// The import of current students (#581, slice B2, prototype v24): the empty
// file, the check with a refused row and the desks, the import, the list of
// new Admission Numbers, and undoing it. Every student is made up here. The
// page takes a claimed test year of its own (?year=), so no other spec's
// seats change.

const sheet = async (download: Promise<Download>) => readXlsxFile(await readFile((await (await download).path())!))

test("a head checks a file, imports it, downloads the new numbers and undoes the import", async ({ page }) => {
  const { year, className, done } = await streamYear()
  try {
    const from = LEAD_CLASSES[LEAD_CLASSES.indexOf(className) - 1] as LeadClass
    // One desk for two students: one sits, one waits.
    await open(year, className, "A", "Mixed", 1)
    // A head who sees Seats too, as the heads' roles do.
    const head = await createThrowawayStaff(["leads.view", "current_students.manage", "payments.view"])
    await signInOnce(page, head.email, head.password)
    await expect(page).toHaveURL(/\/staff$/)
    await page.goto(`/staff/seats/import?year=${year}`)
    await expect(page.getByRole("heading", { name: "Import current students" })).toBeVisible()
    await expect(page.getByText(`The students of ${year - 1} move up one class and take their seats for ${year}.`)).toBeVisible()

    const empty = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download the empty Excel file" }).click()
    expect((await sheet(empty))[0].data).toEqual([["Class", "Stream", "First name", "Middle name", "Last name", "Boy or girl", "Day or boarding", "Parent’s name", "Parent’s phone"]])

    const tag = randomUUID().slice(0, 6).toUpperCase()
    const name = `students-${tag}.xlsx`
    const file = await writeXlsxFile([
      ["Class", "Stream", "First name", "Middle name", "Last name", "Boy or girl", "Day or boarding", "Parent’s name", "Parent’s phone"],
      [from, "A", `AMINA${tag}`, "JUMA", "HASSAN", "Girl", null, null, null],
      [from, "A", `BARAKA${tag}`, null, "ALI", "Boy", "Day", null, null],
      [from, "A", `CHIKU${tag}`, null, "SALIM", null, null, null, null],
    ]).toBuffer()
    await page.getByLabel("Excel or CSV file").setInputFiles({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: file })
    await page.getByRole("button", { name: "Check the file" }).click()

    await expect(page.getByRole("heading", { name: `Check ${name}` })).toBeVisible()
    await expect(page.getByText("1 row cannot be imported: “Boy or girl” is empty. Download it, correct it and upload that file.")).toBeVisible()
    const table = page.getByRole("table", { name: `Where the students of ${name} move` })
    // The heading row, then the class, then All classes.
    await expect(table.getByRole("row").nth(1)).toHaveText(new RegExp(`^\\s*${from}\\s*2\\s*${className}\\s*1\\s*1\\s*$`))

    const refused = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download refused rows (1)" }).click()
    const refusedRows = (await sheet(refused))[0].data
    expect(refusedRows[1].map((cell) => cell ?? "")).toEqual([from, "A", `CHIKU${tag}`, "", "SALIM", "", "", "", "", "“Boy or girl” is empty", "4"])

    await page.getByRole("button", { name: "Import 2 students" }).click()
    await expect(page.getByRole("heading", { name: `${name} is imported` })).toBeVisible()
    await expect(page.getByText(`2 current students now have a record and a new Admission Number. 1 holds an orange seat for ${year}. 1 waits for a stream.`)).toBeVisible()

    const numbers = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download the Admission Numbers" }).click()
    const list = (await sheet(numbers))[0].data
    expect(list[0]).toEqual(["Class in the file", "Student", "Admission Number", "Class", "Stream"])
    expect(list.slice(1).map((row) => [row[0], row[1], row[3]])).toEqual([
      [`${from} A`, `AMINA${tag} JUMA HASSAN`, className],
      [`${from} A`, `BARAKA${tag} ALI`, className],
    ])
    expect(list.slice(1).every((row) => /^ADMSN-\d{5}$/.test(String(row[2])))).toBe(true)

    // The address keeps the import: a reload, or coming back from Seats, opens the same result.
    await expect(page).toHaveURL(/[?&]batch=[0-9a-f-]{36}/)
    const reopenedAt = page.url()
    await page.getByRole("link", { name: "Open Seats" }).click()
    await expect(page.getByRole("heading", { name: "Seats", level: 1 })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole("heading", { name: `${name} is imported` })).toBeVisible()
    await page.reload()
    await expect(page.getByRole("heading", { name: `${name} is imported` })).toBeVisible()
    await expect(page.getByText(`2 current students now have a record and a new Admission Number. 1 holds an orange seat for ${year}.`, { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Download the Admission Numbers" })).toBeVisible()
    // Without the year in the address, the import still shows the year it was put on file for.
    const withoutYear = new URL(reopenedAt)
    withoutYear.searchParams.delete("year")
    await page.goto(withoutYear.toString())
    await expect(page.getByText(`2 current students now have a record and a new Admission Number. 1 holds an orange seat for ${year}.`, { exact: true })).toBeVisible()
    await page.goto(reopenedAt)

    await page.getByRole("button", { name: "Undo this import" }).click()
    await expect(page.getByRole("heading", { name: `Undo the import of ${name}?` })).toBeVisible()
    await expect(page.getByText("2 students lose their record, their Admission Number and their seat. A student with a payment stays.")).toBeVisible()
    await page.getByRole("button", { name: "Undo the import" }).click()
    await expect(page.getByRole("heading", { name: "The import is undone" })).toBeVisible()
    await expect(page.getByText("2 students were removed. Correct the file and import it again.")).toBeVisible()
    await expect(page).not.toHaveURL(/batch=/)
    await page.getByRole("button", { name: "Import again" }).click()
    await expect(page.getByRole("heading", { name: "1. Fill in the file" })).toBeVisible()
    // An undone import's address shows the upload again.
    await page.goto(reopenedAt)
    await expect(page.getByRole("heading", { name: "1. Fill in the file" })).toBeVisible()
  } finally {
    await done()
  }
})

test("staff who may not import current students are refused the page and see no button on Seats", async ({ page }) => {
  const staff = await createThrowawayStaff(["leads.view", "payments.view"])
  await signInOnce(page, staff.email, staff.password)
  await expect(page).toHaveURL(/\/staff$/)
  await page.goto("/staff/seats")
  await expect(page.getByRole("heading", { name: "Seats", level: 1 })).toBeVisible()
  await expect(page.getByRole("link", { name: "Import current students" })).toHaveCount(0)
  await page.goto("/staff/seats/import")
  await expect(page.getByRole("heading", { name: "Import current students" })).toHaveCount(0)
})
