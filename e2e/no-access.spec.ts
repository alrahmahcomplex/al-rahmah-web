import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"

import { asSystem, createThrowawayStaff, signedIn } from "../tests/support/db"
import { ADMISSIONS, SUPER_ADMIN, type FixtureStaff } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// The No access state (school split part 6a, #621; prototype v6): a page of
// students someone can't see keeps its title and shows "You don't have
// access to …" with Request access. Nobody manages the throwaway roles, so
// requests go to the Super Admin; the tests decline and grant in the
// database. Answering on Staff and roles is in e2e/school-split-roles.spec.ts.

const today = tanzaniaToday()
const SUPER = SUPER_ADMIN.name

async function signIn(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

const noAccess = (page: Page, thing: string) => page.getByText(`You don’t have access to ${thing}.`, { exact: true })

async function waitingRequest(staffId: string): Promise<string> {
  return asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string }>("select id from public.access_requests where staff_id = $1 and state = 'waiting'", [staffId])
    return rows[0].id
  })
}

test("a role that sees no students asks for access, is declined, asks again and opens Applicants once granted", async ({ page }) => {
  const person = await createThrowawayStaff(["follow_ups.record"])
  await signIn(page, person)

  // Home keeps the date, and the chart's place says why there are no numbers.
  await expect(noAccess(page, "applicants’ numbers")).toBeVisible()
  await expect(page.getByText(`Send request to ${SUPER} to get access.`)).toBeVisible()
  await expect(page.getByRole("search", { name: "Check in a family" })).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Register students" })).toHaveCount(0)
  await expect(page.getByRole("navigation", { name: "Quick actions" })).toHaveCount(0)
  await expect(page.getByRole("navigation", { name: "Staff" }).getByRole("link", { name: "Seats" })).toHaveCount(0)

  // Applicants: the title alone, then No access.
  await page.goto("/staff/applicants")
  await expect(page.getByRole("heading", { name: "Applicants", level: 1 })).toBeVisible()
  await expect(noAccess(page, "applicants")).toBeVisible()
  await expect(page.getByRole("table")).toHaveCount(0)
  await expect(page.getByRole("searchbox")).toHaveCount(0)

  await page.getByRole("button", { name: "Request access" }).click()
  await expect(page.getByText(`Request sent to ${SUPER}.`, { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Request sent" })).toBeDisabled()
  await expect(page.getByText(`Sent to ${SUPER}. This opens once your role has access.`)).toBeVisible()

  // One request a person: Interviews shows it sent too.
  await page.goto("/staff/interviews")
  await expect(page.getByRole("heading", { name: "Interviews", level: 1 })).toBeVisible()
  await expect(noAccess(page, "interviews")).toBeVisible()
  await expect(page.getByRole("button", { name: "Request sent" })).toBeDisabled()

  // The Super Admin declines it.
  const declined = await (await signedIn(SUPER_ADMIN)).rpc("decline_access_request", { request_id: await waitingRequest(person.id) })
  expect(declined.error).toBeNull()
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short" }).format(new Date())
  await page.goto("/staff/applicants")
  await expect(page.getByText(`${SUPER} declined on ${day}.`)).toBeVisible()
  await page.getByRole("button", { name: "Request again" }).click()
  await expect(page.getByRole("button", { name: "Request sent" })).toBeDisabled()

  // Granted: every role views applicants; both schools let it see them.
  await asSystem((sql) =>
    sql.query("update public.roles set permissions = permissions || '{school.primary,school.secondary}' where id = $1", [person.roleId]),
  )
  await page.reload()
  await expect(page.getByRole("heading", { name: "Applicants", level: 1 })).toBeVisible()
  await expect(noAccess(page, "applicants")).toHaveCount(0)
  await expect(page.getByRole("table")).toBeVisible()
})

// A walk-in in FORM 2, the secondary school.
async function secondaryStudent() {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "HALIMA NOACCESS", relationship: "Mother", phone: `07${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `NEEMA NOACCESS ${randomUUID().slice(0, 6).toUpperCase()}`, className: "FORM 2", enrollmentYear: Number(today.slice(0, 4)) + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  return { leadId: created.data.leadId, admissionNumber: created.data.admissionNumber }
}

test("a student in the other school shows No access on the record and the Family page, asking for that school", async ({ page }) => {
  const [created, other] = await Promise.all([secondaryStudent(), secondaryStudent()])
  const person = await createThrowawayStaff(["leads.view", "school.primary"])
  await signIn(page, person)

  await page.goto(`/staff/applicants/${created.leadId}`)
  await expect(page.getByRole("heading", { name: "Application", level: 1 })).toBeVisible()
  await expect(noAccess(page, "this student")).toBeVisible()
  await expect(page.getByText(created.admissionNumber)).toHaveCount(0)

  await page.goto(`/staff/family?students=${created.leadId},${other.leadId}`)
  await expect(page.getByRole("heading", { name: "Family", level: 1 })).toBeVisible()
  await expect(noAccess(page, "this family")).toBeVisible()
  await page.getByRole("button", { name: "Request access" }).click()
  await expect(page.getByRole("button", { name: "Request sent" })).toBeDisabled()

  // The request asks for the secondary school alone, from the Family page.
  const asked = await asSystem((sql) =>
    sql.query<{ page: string; needs: string[] }>("select page, needs from public.access_requests where staff_id = $1", [person.id]),
  )
  expect(asked.rows).toEqual([{ page: "family", needs: ["school.secondary"] }])

  // A missing student is still not found.
  await page.goto("/staff/applicants/00000000-0000-4000-8000-000000000000")
  await expect(page.getByRole("heading", { name: "This page does not exist", level: 1 })).toBeVisible()
})
