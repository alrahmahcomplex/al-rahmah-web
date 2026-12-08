import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { renderGroupInvitation } from "@/lib/group-invitation"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import { setGroupLink } from "@/lib/services/group-links"
import { createLead } from "@/lib/services/leads"
import { buildWhatsAppLink } from "@/lib/whatsapp"

import { asSystem, signedIn } from "../tests/support/db"
import { ADMISSIONS, MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { claimGroupInvitationYear, currentGroupLink, type GroupInvitationYearClaim } from "../tests/support/group-invitation-years"
import { openLeadHistoryAsSuperAdmin } from "./super-admin"
import { leadUrl } from "./lead-page"
import { signInOnce } from "./log-in"

// Sending the admissions WhatsApp group invitation from a lead's screen
// (#186). Each test moves its leads to an Enrollment year it claims (see
// tests/support/group-invitation-years.ts), so its group link and counts
// reach no other test's lead.
// The wa.me tab is checked by its address and never reaches WhatsApp.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const claims: GroupInvitationYearClaim[] = []

// With `link: false`, a year where no link has ever been saved.
async function unusedYear(options?: { link: boolean }): Promise<number> {
  const claim = await claimGroupInvitationYear(options)
  claims.push(claim)
  return claim.year
}

test.afterEach(async () => {
  await Promise.all(claims.splice(0).map((claim) => claim.release()))
})

const inviteLink = () => `https://chat.whatsapp.com/${randomUUID().replaceAll("-", "").slice(0, 22)}`
const mobile = () => `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}`
const spaced = (local: string) => `+255 ${local.slice(1, 4)} ${local.slice(4, 7)} ${local.slice(7)}`

// Without `seen`, replaces whatever link an earlier test left in the year.
async function saveLink(year: number, link = inviteLink(), seen?: string | null) {
  const saved = await setGroupLink(await signedIn(MANAGER), year, link, seen === undefined ? await currentGroupLink(year) : seen)
  if (!saved.ok) throw new Error(`could not save the link: ${saved.error}`)
  return link
}

async function visitedLead(year: number, options: { contactId?: string; whatsapp?: string } = {}) {
  const studentName = `Invitee ${randomUUID().slice(0, 6)}`
  const phone = mobile()
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: options.contactId
      ? { contactId: options.contactId }
      : { contact: { fullName: "Invitation Parent", relationship: "Father", phone, whatsapp: options.whatsapp } },
    student: { fullName: studentName, className: "STD 2", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const id = created.data.leadId
  const contactId = await asSystem(async (sql) => {
    await sql.query("update public.leads set enrollment_year = $2 where id = $1", [id, year])
    return (await sql.query<{ id: string }>("select guardian_contact_id as id from public.leads where id = $1", [id])).rows[0].id
  })
  return { id, studentName, phone, contactId }
}

function message(year: number, link: string) {
  const rendered = renderGroupInvitation(year, link)
  if (!rendered.ok) throw new Error("the expected invitation could not be rendered")
  return rendered.data
}

const panel = (page: Page) => page.getByRole("region", { name: "WhatsApp group invitation" })
const sentToday = (year: number) => `Invitation to the ${year} group sent on ${formatDate(today)} by ${ADMISSIONS.name}`

test.describe("the group invitation on a lead's screen", () => {
  test.beforeEach(async ({ context }) => {
    await context.route("https://wa.me/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>wa.me</title>" }))
  })

  for (const channel of ["whatsapp", "phone"] as const) {
    test(`sends through WhatsApp to the ${channel === "whatsapp" ? "WhatsApp contact" : "direct phone"}, records it, and stays available`, async ({
      page,
    }) => {
      const year = await unusedYear()
      const link = await saveLink(year)
      const whatsapp = channel === "whatsapp" ? mobile() : undefined
      const lead = await visitedLead(year, { whatsapp })
      const number = whatsapp ?? lead.phone

      await signIn(page, ADMISSIONS)
      await page.goto(leadUrl(lead.id, "Interview"))
      await expect(panel(page)).toContainText("No invitation sent yet.")
      await expect(panel(page)).toContainText(
        channel === "whatsapp" ? `To the WhatsApp number ${spaced(number)}.` : `To the direct phone ${spaced(number)},`,
      )
      await expect(panel(page).getByRole("group", { name: "Invitation preview" })).toHaveText(message(year, link), {
        useInnerText: true,
      })

      const expected = buildWhatsAppLink(message(year, link), `255${number.slice(1)}`)
      if (!expected.ok) throw new Error("the expected link could not be built")
      const leadPage = page.url()
      const opened = page.waitForEvent("popup")
      await panel(page).getByRole("button", { name: "Send WhatsApp group invitation" }).click()
      const tab = await opened
      await tab.waitForURL(/^https:\/\/wa\.me\//)
      expect(tab.url()).toBe(expected.data)

      await expect(panel(page).getByRole("status")).toHaveText("Recorded as sent. WhatsApp opened in a new tab: press send there.")
      await expect(panel(page)).toContainText(`${sentToday(year)}.`)
      await expect(panel(page)).not.toContainText(/received|joined/i)
      expect(page.url()).toBe(leadPage)
      await expect(panel(page).getByRole("button", { name: "Send WhatsApp group invitation" })).toBeVisible()

      await openLeadHistoryAsSuperAdmin(page, lead.id)
      await expect(page.getByText("sent the WhatsApp group invitation")).toBeVisible()
    })
  }
})
