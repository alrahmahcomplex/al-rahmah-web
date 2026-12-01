import { type Page } from "@playwright/test"

import { addCurrentStudent, flushSeats } from "../tests/support/current-students"
import { asSystem, createThrowawayStaff } from "../tests/support/db"
import { ADMISSIONS } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"
import { open, payDeposit, pupil, streamYear, today, yesterday, type StreamYear } from "./streams"

// Calls about seats (#590, slice C3; prototype Seat Map Build 2 v3): Follow-ups
// lists an orange seat (a current student who has not paid, in a full class,
// after the first instalment's due date) and a lost seat, and Record the
// call saves what the parent said; the stream page's orange seat offers the
// same sheet. The test claims a year of its own (e2e/streams.ts), whose
// first instalment fell due on 1 Nov 2026. Every name is made up.
// Behaviour only; screenshots in the PR prove the look.

let years: StreamYear[] = []
let students: string[] = []

test.afterEach(async () => {
  // Withdrawn current students are Declined: off both lists, their lost seat cleared.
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

const DAY = 24 * 60 * 60 * 1000

/** "05/12/2026", as the date field takes it, and "5 Dec", as a chip says it. */
function inDays(days: number) {
  const [y, m, d] = today.split("-").map(Number)
  const day = new Date(Date.UTC(y, m - 1, d) + days * DAY)
  return {
    typed: `${String(day.getUTCDate()).padStart(2, "0")}/${String(day.getUTCMonth() + 1).padStart(2, "0")}/${day.getUTCFullYear()}`,
    iso: day.toISOString().slice(0, 10),
    chip: `${day.getUTCDate()} ${day.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`,
  }
}

/**
 * A full stream of two seats: an orange current student and a new child who
 * paid a deposit; and a second current student who lost a seat to that child.
 */
async function fullStream() {
  const fixture = await streamYear()
  years.push(fixture)
  const { year, className } = fixture
  await open(year, className, "A", "Mixed", 2)
  const orangeName = `ORANGE ${crypto.randomUUID().slice(0, 6).toUpperCase()} PUPIL`
  const orange = await asSystem(async (sql) => {
    const id = await addCurrentStudent(sql, year, className, { name: orangeName })
    await flushSeats(sql)
    return id
  })
  students.push(orange)
  const taker = await pupil(year, className)
  await payDeposit(taker.id, yesterday)
  const lostName = `LOST ${crypto.randomUUID().slice(0, 6).toUpperCase()} PUPIL`
  const lost = await asSystem(async (sql) => {
    const id = await addCurrentStudent(sql, year, className, { name: lostName })
    await flushSeats(sql)
    await sql.query(
      `insert into public.lost_seats (lead_id, enrollment_year, class_name, stream_id, stream_label, stream_takes, taken_by_lead_id, taken_by_payment_id, rule)
       select $1, $2, $3, s.id, s.label, s.takes, $4, (select p.id from public.school_fee_payments p where p.lead_id = $4 limit 1), 'orange'
       from public.streams s where s.enrollment_year = $2 and s.class_name = $3`,
      [id, year, className, taker.id],
    )
    return id
  })
  students.push(lost)
  return { year, className, orangeName, lostName }
}

const orangeList = (page: Page) => page.getByRole("region", { name: /^Orange seats/ })
const lostList = (page: Page) => page.getByRole("region", { name: /^Lost seats/ })
const rowOf = (list: ReturnType<typeof orangeList>, name: string) => list.getByRole("listitem").filter({ hasText: name })

test("Follow-ups lists the orange and the lost seat, and Record the call saves what the parent said", async ({ page }) => {
  const { className, orangeName, lostName } = await fullStream()
  const tomorrow = inDays(1)

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto("/staff/follow-ups")
  await expect(page.getByText(/\d+ calls? about (a )?seats? (is|are) waiting\./)).toBeVisible()

  const orange = rowOf(orangeList(page), orangeName)
  // Another spec's year may add its own due date to the caption.
  await expect(orangeList(page)).toContainText(/Current students who did not pay by .*1 Nov 2026.*, in a class with no empty seat\./)
  await expect(orange).toContainText(`${className} A · No parent on file`)
  await expect(orange).toContainText("Not called")

  const lost = rowOf(lostList(page), lostName)
  await expect(lostList(page)).toContainText("Their seat went to another family. Call the parent.")
  await expect(lost).toContainText("Current student, nothing paid")
  await expect(lost).toContainText("Not called")

  // The orange seat: a date keeps the seat until that day.
  await orange.getByRole("button", { name: "Record the call" }).click()
  const sheet = page.getByRole("dialog", { name: orangeName })
  await expect(sheet).toContainText("No parent on file")
  await sheet.getByRole("button", { name: "Save the call" }).click()
  await expect(sheet.getByRole("alert")).toHaveText("Choose what the parent said.")
  await expect(sheet.getByRole("button", { name: "Leaves the school" })).toHaveCount(0)
  await sheet.getByRole("button", { name: "Will pay by a date" }).click()
  await expect(sheet).toContainText("The seat stays until that day.")
  await sheet.getByLabel("Pays by").fill(tomorrow.typed)
  await sheet.getByLabel("Note (optional)").fill("Mother will bring it.")
  await sheet.getByRole("button", { name: "Save the call" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Call saved" })).toBeVisible()
  await expect(sheet).toBeHidden()
  await expect(orange).toContainText(`Pays by ${tomorrow.chip}`)

  // The lost current student who paid nothing: pays by a date, or leaves.
  await lost.getByRole("button", { name: "Record the call" }).click()
  const lostSheet = page.getByRole("dialog", { name: lostName })
  await expect(lostSheet.getByRole("button", { name: "Wants the money back" })).toHaveCount(0)
  await lostSheet.getByRole("button", { name: "Leaves the school" }).click()
  await expect(lostSheet).toContainText("A head of school removes the student from")
  await expect(lostSheet.getByLabel("Pays by")).toHaveCount(0)
  await lostSheet.getByRole("button", { name: "Save the call" }).click()
  await expect(lostSheet).toBeHidden()
  await expect(lost).toContainText("Leaves the school")
})

test("the stream page's orange seat says what the parent said and records a new call", async ({ page }) => {
  const { year, className, orangeName } = await fullStream()

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/seats?year=${year}`)
  await page.getByRole("list", { name: `${className} streams` }).getByRole("link", { name: `${className} A` }).click()
  await page.getByRole("button", { name: /^Occupied, Admission Number \d+$/ }).click()
  const popover = page.getByRole("dialog", { name: orangeName })
  await expect(popover).toContainText("Not called")
  await popover.getByRole("button", { name: "Record the call" }).click()

  const sheet = page.getByRole("dialog", { name: orangeName }).filter({ hasText: "What the parent said" })
  await sheet.getByRole("button", { name: "Gave no date" }).click()
  await expect(sheet).toContainText("The seat can go to a family who pays.")
  await sheet.getByRole("button", { name: "Save the call" }).click()
  await expect(sheet).toBeHidden()

  await page.getByRole("button", { name: /^Occupied, Admission Number \d+$/ }).click()
  await expect(page.getByRole("dialog", { name: orangeName })).toContainText("No date · seat can go")
})

test("an orange seat in a class with room stays off the call until a call is recorded (#590, C1d)", async ({ page }) => {
  const fixture = await streamYear()
  years.push(fixture)
  const { year, className } = fixture
  await open(year, className, "A", "Mixed", 3)
  const orangeName = `ORANGE ${crypto.randomUUID().slice(0, 6).toUpperCase()} PUPIL`
  const orange = await asSystem(async (sql) => {
    const id = await addCurrentStudent(sql, year, className, { name: orangeName })
    await flushSeats(sql)
    return id
  })
  students.push(orange)

  await signInOnce(page, ADMISSIONS.email, ADMISSIONS.password)
  await page.goto(`/staff/seats?year=${year}`)
  await page.getByRole("list", { name: `${className} streams` }).getByRole("link", { name: `${className} A` }).click()
  const streamPage = page.url()
  await page.getByRole("button", { name: /^Occupied, Admission Number \d+$/ }).click()
  const popover = page.getByRole("dialog", { name: orangeName })
  await expect(popover).toContainText("Open the student")
  await expect(popover).not.toContainText("Not called")
  await expect(popover.getByRole("button", { name: "Record the call" })).toHaveCount(0)

  // A promise recorded earlier, while the class was full, stays in sight.
  const promised = inDays(3)
  await asSystem((sql) =>
    sql.query(
      `insert into public.seat_calls (lead_id, enrollment_year, kind, outcome, promised_on, called_by, request_id)
       values ($1, $2, 'orange', 'pays_by_date', $3, $4, gen_random_uuid())`,
      [orange, year, promised.iso, ADMISSIONS.id],
    ),
  )
  await page.goto(streamPage)
  await page.getByRole("button", { name: /^Occupied, Admission Number \d+$/ }).click()
  const after = page.getByRole("dialog", { name: orangeName })
  await expect(after).toContainText(`Pays by ${promised.chip}`)
  await expect(after.getByRole("button", { name: "Record the call" })).toBeVisible()
})

test("staff who may view applicants but not record follow-ups see the lists without Record the call", async ({ page }) => {
  const { orangeName, lostName } = await fullStream()
  const viewer = await createThrowawayStaff(["leads.view"])

  await signInOnce(page, viewer.email, viewer.password)
  await page.goto("/staff/follow-ups")
  await expect(rowOf(orangeList(page), orangeName)).toContainText("Not called")
  await expect(rowOf(lostList(page), lostName)).toContainText("Not called")
  await expect(page.getByRole("button", { name: "Record the call" })).toHaveCount(0)
})
