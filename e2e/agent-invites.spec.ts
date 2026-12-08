import { randomInt, randomUUID } from "node:crypto"

import { type Browser, type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { signedIn } from "../tests/support/db"
import { MANAGER, SEEDED_AGENT, type FixtureStaff } from "../tests/support/fixtures"
import { chooseLanguage } from "./discount-code"
import { agentRow, findAgent, openAgent } from "./agents-list"
import { logIn, signInOnce } from "./log-in"

// Agent invites and the Discount code sign-in (#191) end to end: the Manager
// sends the invite from the Agents screen, the email lands in local Mailpit,
// and the agent sets a password and lands on their students. Each test makes
// its own agent with an example.test email, so parallel tests never read
// each other's email; the seeded agent only signs in.

const MAILPIT = "http://127.0.0.1:55424"
const PASSWORD = "agent-e2e-password"

// The Discount code pages ask a first-time visitor for a language; these
// specs start with it set.
test.beforeEach(async ({ context }) => {
  await chooseLanguage(context, "sw")
})

async function signInStaff(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

// Discount code holders sign in on the same page as staff (#264).
const signInAgent = logIn

// An Approved agent of the test's own, created by the Manager with an email.
async function newAgent() {
  const suffix = randomUUID().slice(0, 8)
  const fullName = `Rehema Invite ${suffix}`
  const email = `rehema-${suffix}@example.test`
  // The Manager's create, as the Agents screen calls it.
  const { data, error } = await (await signedIn(MANAGER)).rpc("create_marketing_agent", {
    full_name: fullName,
    // A leading 7 keeps it clear of the seeded 700 000 numbers.
    phone: `07${String(randomInt(10_000_000, 100_000_000))}`,
    whatsapp: "",
    email,
    code: "",
  })
  const row = data as { outcome: string; agent: { id: string; code: string } } | null
  if (error || row?.outcome !== "created") throw new Error(`could not create: ${JSON.stringify(error ?? row)}`)
  return { id: row.agent.id, code: row.agent.code, fullName, email }
}

type Email = { subject: string; html: string; link: string }

async function invitesTo(email: string): Promise<Email[]> {
  const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
  const { messages } = (await search.json()) as { messages: { ID: string; Created: string }[] }
  const ordered = [...messages].sort((a, b) => a.Created.localeCompare(b.Created))
  return Promise.all(
    ordered.map(async ({ ID }) => {
      const message = (await (await fetch(`${MAILPIT}/api/v1/message/${ID}`)).json()) as { Subject: string; HTML: string }
      const href = message.HTML.match(/href="([^"]*token_hash[^"]*)"/)?.[1] ?? ""
      return { subject: message.Subject, html: message.HTML, link: href.replaceAll("&amp;", "&") }
    }),
  )
}

async function waitForInvite(email: string): Promise<Email> {
  await expect.poll(async () => (await invitesTo(email)).length, { timeout: 15_000 }).toBe(1)
  return (await invitesTo(email))[0]
}

// The agent's row and sheet on Marketing Agents (#669): Send invite sits in the sheet's Account section.
async function openAgentsScreen(page: Page, agent: { fullName: string; code: string }) {
  return openAgent(page, agent)
}

async function sendInvite(page: Page, agent: { fullName: string; code: string; email: string }) {
  await expect(await findAgent(page, agent)).toContainText("Not invited")
  const sheet = await openAgentsScreen(page, agent)
  await expect(sheet).toContainText("Invite not sent")
  await sheet.getByRole("button", { name: `Send invite to ${agent.fullName.toUpperCase()}` }).click()
  await expect(page.getByText(`Invite sent to ${agent.email}.`)).toBeVisible()
  return waitForInvite(agent.email)
}

async function setPassword(page: Page) {
  await page.getByLabel("Nenosiri jipya", { exact: true }).fill(PASSWORD)
  await page.getByLabel("Rudia nenosiri jipya").fill(PASSWORD)
  await page.getByRole("button", { name: "Weka nenosiri" }).click()
}

async function newContextPage(browser: Browser) {
  const context = await browser.newContext()
  await chooseLanguage(context, "sw")
  return context.newPage()
}

test("the Manager sends the invite; the agent sets a password from the email and lands on their students", async ({
  page,
  browser,
}) => {
  const agent = await newAgent()
  await signInStaff(page, MANAGER)

  const email = await sendInvite(page, agent)
  await page.keyboard.press("Escape")
  await expect(agentRow(page, agent.code)).toContainText("Invite sent")
  await expect(agentRow(page, agent.code)).not.toContainText(/deliver/i)

  expect(email.subject).toBe("Welcome to Al-Rahmah Admissions Portal - Setup your Account Today!")
  expect(email.link).toMatch(/^http:\/\/localhost:3100\/discount-code\/set-password\?token_hash=[^&]+&type=invite$/)
  // The Discount code wording: Swahili first, the sign-in address and the expiry.
  expect(email.html).toContain("Weka nenosiri")
  expect(email.html).toMatch(/href="[^"]*\/auth"/)
  expect(email.html).toContain("saa 24")
  expect(email.html).not.toMatch(/Admissions Manager to send a new invite/)

  const agentPage = await newContextPage(browser)
  await agentPage.goto(email.link)
  await expect(agentPage.getByRole("heading", { name: "Weka nenosiri lako" })).toBeVisible()
  await expect(agentPage.getByText("Angalau herufi")).toBeVisible()
  // The show/hide toggle shows both boxes.
  await agentPage.getByRole("button", { name: "Onyesha nenosiri" }).click()
  await expect(agentPage.getByLabel("Nenosiri jipya", { exact: true })).toHaveAttribute("type", "text")
  await setPassword(agentPage)

  // Once, right after the password: approved, signed in, and the button on (#497 state 4, #539).
  await expect(agentPage).toHaveURL(/\/home$/)
  await expect(agentPage.getByRole("heading", { name: "Umeidhinishwa!" })).toBeVisible()
  await agentPage.getByRole("button", { name: "Ona Wanafunzi Niliowaleta" }).click()
  await expect(agentPage.getByText(agent.code, { exact: true })).toBeVisible()
  await expect(agentPage.getByRole("heading", { name: "Umeidhinishwa!" })).toHaveCount(0)
  // Spent: neither the page nor the old address with a flag brings it back.
  await agentPage.reload()
  await expect(agentPage.getByText(agent.code, { exact: true })).toBeVisible()
  await agentPage.goto("/discount-code/students?welcome=1")
  await expect(agentPage).toHaveURL(/\/home(\?welcome=1)?$/)
  await expect(agentPage.getByText(agent.code, { exact: true })).toBeVisible()
  await expect(agentPage.getByRole("heading", { name: "Umeidhinishwa!" })).toHaveCount(0)

  await expect(await findAgent(page, agent)).toContainText("Joined")
})

test("a signed-in browser opening sign-in goes to its own side, and an agent never reaches the staff side", async ({
  page,
  browser,
}) => {
  await signInStaff(page, MANAGER)
  await page.goto("/auth")
  await expect(page).toHaveURL(/\/staff$/)
  // The agents home sends staff to sign-in, which sends them home.
  await page.goto("/discount-code/students")
  await expect(page).toHaveURL(/\/staff$/)

  const agentPage = await newContextPage(browser)
  await signInAgent(agentPage, SEEDED_AGENT.email, SEEDED_AGENT.password)
  await expect(agentPage).toHaveURL(/\/home$/)
  await agentPage.goto("/auth")
  await expect(agentPage).toHaveURL(/\/home$/)
  await agentPage.goto("/staff")
  await expect(agentPage).toHaveURL(/\/home$/)
})
