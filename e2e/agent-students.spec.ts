import { expect, test, type Page } from "@playwright/test"

import { agentWithLogin, studentInterview, studentLead, type StudentsAgent } from "../tests/support/agent-students"
import { signedIn } from "../tests/support/db"
import { MANAGER } from "../tests/support/fixtures"
import { chooseLanguage } from "./discount-code"
import { logIn } from "./log-in"

// The agents app (#195, #497, #539) on a phone: /home, /students,
// /students/[id] and /reminders. Each test makes its own agent and leads with
// invented names.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

async function signInAgent(page: Page, agent: StudentsAgent) {
  await chooseLanguage(page.context(), "sw")
  await logIn(page, agent.email, agent.password)
  await expect(page).toHaveURL(/\/home$/)
}

test("the agent lands on /home, sees stats, opens /students and /students/[id] with results only once paid", async ({ page }) => {
  const agent = await agentWithLogin()
  const other = await agentWithLogin()
  const declined = await studentLead({ name: "Neema Kadi", code: agent.code, status: "Declined", createdAt: "2026-09-01 09:00+03" })
  await studentInterview(declined, { result: "Failed", score: 31.5, paid: true, registeredAt: "2026-09-04 09:00+03" })
  const waiting = await studentLead({ name: "Juma Kadi", code: agent.code, status: "Interviewed", createdAt: "2026-09-02 09:00+03" })
  await studentInterview(waiting, { result: "Passed", score: 88, paid: false, registeredAt: "2026-09-05 09:00+03" })
  const passed = await studentLead({ name: "Asha Kadi", code: agent.code, status: "Interviewed", createdAt: "2026-09-03 09:00+03" })
  await studentInterview(passed, { result: "Passed", score: 72.5, paid: true, registeredAt: "2026-09-06 09:00+03" })
  const closed = await studentLead({ name: "Tatu Kadi", code: agent.code, status: "Visited", closure: "Inactive", createdAt: "2026-09-04 09:00+03" })
  const foreignId = await studentLead({ name: "Siri Nje", code: other.code, status: "Applied" })

  await signInAgent(page, agent)
  await expect(page.getByRole("heading", { name: "Habari, Rehema!" })).toBeVisible()
  await expect(page.getByText(agent.code, { exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Shiriki code kwenye WhatsApp" })).toBeVisible()

  // Stat tiles link to /students.
  await page.getByRole("link", { name: /Waliojisajili wote/ }).click()
  await expect(page).toHaveURL(/\/students$/)
  const studentRows = page.locator("main a.kit-row")
  // In name order, not by when the record was made.
  await expect(studentRows).toHaveText([/Asha Kadi/, /Juma Kadi/, /Neema Kadi/, /Tatu Kadi.*haendelei kwa sasa/])
  await expect(page.getByRole("main")).not.toContainText(/Staff-only explanation|Mzazi|\+2556|50,000|50000|Inactive|Family requested closure/)

  // Open Tatu Kadi -> shows "haendelei kwa sasa" without exposing closure reason.
  await page.goto(`/students/${closed}`)
  await expect(page.getByText("haendelei kwa sasa")).toBeVisible()
  await expect(page.getByRole("main")).not.toContainText(/Inactive|Family requested closure/)

  // Open Asha Kadi -> paid result shows.
  await page.goto(`/students/${passed}`)
  await expect(page).toHaveURL(new RegExp(`/students/${passed}$`))
  await expect(page.getByRole("heading", { name: "Asha Kadi" })).toBeVisible()
  await expect(page.getByText("Amefaulu · alama 72.5%")).toBeVisible()

  // Open Juma Kadi -> unpaid result stays hidden.
  await page.goto(`/students/${waiting}`)
  await expect(page.getByText("Matokeo bado hayajatoka")).toBeVisible()
  await expect(page.getByRole("main")).not.toContainText("88")

  // Open Neema Kadi -> Declined with translated reason.
  await page.goto(`/students/${declined}`)
  await expect(page.getByText("Hakuendelea")).toBeVisible()
  await expect(page.getByText("Hakufaulu usaili")).toBeVisible()

  // Another agent's student and a missing id show the same not-found page.
  await page.goto(`/students/${foreignId}`)
  await expect(page.getByText("Mwanafunzi huyu hajapatikana")).toBeVisible()
  await page.goto("/students/00000000-0000-4000-8000-000000000999")
  await expect(page.getByText("Mwanafunzi huyu hajapatikana")).toBeVisible()

  // Switch language from the top bar menu.
  await page.goto("/home")
  await page.getByRole("button", { name: "Menyu" }).click()
  await page.getByRole("button", { name: "English" }).click()
  await expect(page.getByRole("heading", { name: "Hello, Rehema!" })).toBeVisible()
})

test("a switched-off agent sees only the paused card and signs out via the menu confirmation sheet", async ({ page }) => {
  const agent = await agentWithLogin()
  await studentLead({ name: "Siri Kadi", code: agent.code })
  await signInAgent(page, agent)
  await expect(page.getByText(agent.code, { exact: true })).toBeVisible()

  const { error } = await (await signedIn(MANAGER)).rpc("change_marketing_agent_status", {
    agent_id: agent.id,
    kind: "switched_off",
    reason: "Left the school",
  })
  expect(error).toBeNull()

  await page.reload()
  const alert = page.getByRole("main").getByRole("alert")
  await expect(alert.getByRole("heading", { name: "Code yako imesimamishwa" })).toBeVisible()
  await expect(alert).toContainText("Ofisi ya Masoko imesimamisha Code yako ya Punguzo kwa sasa.")
  await expect(alert).not.toContainText("switched_off")
  await expect(page.getByRole("main")).not.toContainText("Siri Kadi")
  await expect(page.getByRole("main")).not.toContainText(agent.code)

  await page.getByRole("button", { name: "Menyu" }).click()
  await page.getByRole("menuitem", { name: "Toka" }).click()
  const sheet = page.getByRole("dialog", { name: "Utoke kwenye akaunti?" })
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button", { name: "Toka" }).click()
  await expect(page).toHaveURL(/\/auth$/)

  // Signed out for real: /home now asks to sign in.
  await page.goto("/home")
  await expect(page).toHaveURL(/\/auth\?from=home$/)
})
