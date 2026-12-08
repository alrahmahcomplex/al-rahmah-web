import { randomInt } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { renderResultMessage } from "@/lib/result-messages"
import { buildWhatsAppLink } from "@/lib/whatsapp"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { recordInterviewResult, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import { getLatestResultRelease, releaseResult } from "@/lib/services/result-release"

import { signedIn } from "../tests/support/db"
import { ACCOUNTANT, ADMISSIONS, type FixtureStaff } from "../tests/support/fixtures"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// Releasing an interview result through WhatsApp or by SMS from the lead
// screen's interview panel. The wa.me tab is checked by its address and never reaches
// WhatsApp.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))
const OFFICE_PHONE = "+255 673 526 644"

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const digits = (count: number) => String(randomInt(0, 10 ** count)).padStart(count, "0")

// A lead of the test's own, interviewed and Passed with 81.5% unless asked
// otherwise, with its fee Not Paid and a separate WhatsApp number unless
// given only a phone.
async function interviewedLead({
  phone = `06${digits(8)}`,
  whatsapp = `07${digits(8)}`,
  result = "Passed",
  score = 81.5,
  parentName = "Release Parent",
}: { phone?: string; whatsapp?: string | null; result?: "Passed" | "Failed"; score?: number; parentName?: string } = {}) {
  // Letters only: an SMS leaves digits out of names.
  const studentName = `Candidate ${Array.from({ length: 6 }, () => String.fromCharCode(97 + randomInt(26))).join("")}`
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: parentName, relationship: "Mother", phone, whatsapp: whatsapp ?? undefined },
    },
    student: { fullName: studentName, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  const interviewId = registered.data.interviewId
  const recorded = await recordInterviewResult(await signedIn(ADMISSIONS), interviewId, { interviewDate: today, result, score })
  if (!recorded.ok) throw new Error(`result failed: ${recorded.error}`)
  return { id: created.data.leadId, interviewId, studentName, phone, whatsapp: whatsapp ?? "", admissionNumber: created.data.admissionNumber }
}

async function markPaid(interviewId: string) {
  const marked = await setInterviewFeeStatus(await signedIn(ACCOUNTANT), interviewId, "paid")
  if (!marked.ok) throw new Error(`fee failed: ${marked.error}`)
}

const release = (page: Page) => page.getByRole("region", { name: "Result release" })
const sentToday = `Sent by WhatsApp on ${formatDate(today)} by ${ADMISSIONS.name}`

test.describe("releasing a result through WhatsApp", () => {
  test("blocked while the fee is Not Paid; once Paid, staff check the SMS, and Also send through WhatsApp opens the WhatsApp message addressed to the parent", async ({
    page,
    context,
  }) => {
    const lead = await interviewedLead()
    // The wa.me tab never leaves the test.
    await context.route("https://wa.me/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>wa.me</title>" }))

    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead.id, "Interview"))
    await expect(release(page)).toContainText("Not sent yet.")
    await expect(release(page)).toContainText("The result can't be sent until the interview fee is Paid. The family owes TZS 50,000.")
    await expect(release(page).getByRole("button", { name: "Also send through WhatsApp" })).toHaveCount(0)
    await expect(release(page).getByRole("button", { name: "Send result by SMS" })).toHaveCount(0)
    await expect(release(page).getByRole("group", { name: "SMS text" })).toHaveCount(0)

    await markPaid(lead.interviewId)
    await page.reload()

    const message = renderResultMessage({
      channel: "whatsapp",
      result: "passed",
      parentName: "Release Parent",
      studentName: lead.studentName,
      score: 81.5,
      admissionNumber: lead.admissionNumber,
      className: "STD 4",
      enrollmentYear: thisYear + 1,
      officePhone: OFFICE_PHONE,
    })
    if (!message.ok) throw new Error("the expected message could not be rendered")
    const link = buildWhatsAppLink(message.data.text, `255${lead.whatsapp.slice(1)}`)
    if (!link.ok) throw new Error("the expected link could not be built")

    await expect(release(page).getByRole("group", { name: "SMS text" })).toContainText(lead.studentName)

    const leadPage = page.url()
    const opened = page.waitForEvent("popup")
    await release(page).getByRole("button", { name: "Also send through WhatsApp" }).click()
    const tab = await opened
    await tab.waitForURL(/^https:\/\/wa\.me\//)
    expect(tab.url()).toBe(link.data)

    await expect(release(page).getByRole("status")).toHaveText("Recorded as sent. WhatsApp opened in a new tab: press send there.")
    await expect(release(page)).toContainText(sentToday)
    // The message never lands in our own address.
    expect(page.url()).toBe(leadPage)

    await openLeadHistoryAsSuperAdmin(page, lead.id)
    await expect(page.getByText("sent the result by WhatsApp: Passed, 81.5%")).toBeVisible()
  })
})

test.describe("releasing a result by SMS", () => {
  test("Send result by SMS sends it through Beem to the direct phone, and says who sent it", async ({ page }) => {
    const lead = await interviewedLead()
    await markPaid(lead.interviewId)
    const direct = lead.phone.slice(1)
    const spaced = `+255 ${direct.slice(0, 3)} ${direct.slice(3, 6)} ${direct.slice(6)}`

    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead.id, "Interview"))
    await expect(release(page).getByRole("group", { name: "SMS text" })).toContainText(lead.studentName)
    await expect(release(page)).toContainText(`To ${spaced}`)
    await expect(release(page)).toContainText(/\d+ characters · 2 SMS/)
    await release(page).getByRole("button", { name: "Send result by SMS" }).click()

    const sent = release(page).getByRole("status")
    await expect(sent).toContainText(`Sent by SMS to ${spaced} today at `, { timeout: 15_000 })
    await expect(sent).toContainText(`by ${ADMISSIONS.name}. Beem accepted it; the app can't see whether the phone received it.`)
    await expect(release(page).getByRole("group", { name: "SMS text" })).toHaveCount(0)
    await expect(release(page)).toContainText(`Sent by SMS on ${formatDate(today)} by ${ADMISSIONS.name}`)

    await openLeadHistoryAsSuperAdmin(page, lead.id)
    await expect(page.getByText("sent the result by SMS through Beem: Passed, 81.5%")).toBeVisible()
  })
})

test.describe("a send from a stale page", () => {
  test("a page loaded before someone else sent the result is refused, records nothing and closes the WhatsApp tab", async ({
    page,
    context,
  }) => {
    const lead = await interviewedLead()
    await markPaid(lead.interviewId)
    await context.route("https://wa.me/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>wa.me</title>" }))

    await signIn(page, ADMISSIONS)
    await page.goto(leadUrl(lead.id, "Interview"))
    await expect(release(page)).toContainText("Not sent yet.")

    // Someone else sends it while this page is open.
    const other = await releaseResult(await signedIn(ADMISSIONS), lead.interviewId, "sms", { officePhone: OFFICE_PHONE })
    if (!other.ok) throw new Error(`release failed: ${other.error}`)

    const opened = page.waitForEvent("popup")
    await release(page).getByRole("button", { name: "Also send through WhatsApp" }).click()
    const tab = await opened
    await expect(release(page).getByRole("alert")).toHaveText(
      "This result was sent by someone else meanwhile, so nothing was sent. Reload to see it.",
      { timeout: 15_000 },
    )
    await expect.poll(() => tab.isClosed()).toBe(true)
    await expect(release(page).getByRole("status")).toHaveCount(0)

    const read = await getLatestResultRelease(await signedIn(ADMISSIONS), lead.interviewId)
    if (!read.ok) throw new Error(read.error)
    expect(read.data.count).toBe(1)
  })
})
