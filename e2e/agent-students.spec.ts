import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"

import { currentAdmissionYear } from "../lib/school-calendar"
import { agentWithLogin, studentInterview, studentLead, tanzaniaDaysAgo, type StudentsAgent } from "../tests/support/agent-students"
import { asSystem, signedIn } from "../tests/support/db"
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

// The text a WhatsApp link carries, from its address.
async function whatsAppText(link: ReturnType<Page["getByRole"]>) {
  const href = await link.getAttribute("href")
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/)
  return decodeURIComponent(href!.slice("https://wa.me/?text=".length))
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

test("/students opens on five, Ona wote shows a page, Onyesha zaidi the rest, FilterMenu filters by step, and top bar search finds one student", async ({ page }) => {
  const agent = await agentWithLogin()
  for (let n = 1; n <= 21; n++) {
    await studentLead({ name: `Mtoto ${String(n).padStart(2, "0")} Orodha`, code: agent.code, createdAt: `2026-08-01 ${String(n).padStart(2, "0")}:00+03` })
  }
  await studentLead({ name: "Rehema Visited", code: agent.code, status: "Visited" })
  await signInAgent(page, agent)
  await page.goto("/students")

  await expect(page.locator("main a.kit-row")).toHaveCount(5)
  await page.getByRole("link", { name: "Ona wote (22)" }).click()
  await expect(page).toHaveURL(/\/students\?all=1$/)
  await expect(page.locator("main a.kit-row")).toHaveCount(20)
  await page.getByRole("link", { name: "Onyesha zaidi" }).click()
  await expect(page.locator("main a.kit-row")).toHaveCount(22)
  await expect(page.getByRole("link", { name: "Onyesha zaidi" })).toHaveCount(0)

  // Filter via FilterMenu radio dropdown.
  await page.getByRole("button", { name: /^Chuja:/ }).click()
  await page.getByRole("menuitemradio", { name: /Ametembelea shule/ }).click()
  await expect(page).toHaveURL(/\/students\?step=Visited$/)
  await expect(page.locator("main a.kit-row")).toHaveText([/Rehema Visited/])

  // Search from top bar.
  const search = page.getByRole("searchbox", { name: "Tafuta mwanafunzi" }).or(page.getByPlaceholder("Tafuta mwanafunzi"))
  await search.fill("mtoto 07")
  await search.press("Enter")
  await expect(page).toHaveURL(/\/students\?q=mtoto\+07/)
  await expect(page.locator("main a.kit-row")).toHaveText([/Mtoto 07 Orodha/])
  await expect(page.getByRole("link", { name: "Onyesha wote" })).toBeVisible()
})

test("with no students yet, /home shows the empty note and the ready-made share messages with the code's amount", async ({ page }) => {
  const agent = await agentWithLogin()
  await signInAgent(page, agent)
  await expect(page.getByRole("heading", { name: "Habari, Rehema!" })).toBeVisible()
  await expect(page.getByText(agent.code, { exact: true })).toBeVisible()
  await expect(page.getByText("Familia ikitumia code yako, utaona hapa kila hatua yake")).toBeVisible()

  const share = page.getByRole("link", { name: "Shiriki kwenye WhatsApp" })
  const link = `/apply?ref=${agent.code}`
  expect(await whatsAppText(share)).toMatch(
    new RegExp(`^Jaza fomu ya udahili ya Al-Rahmah Complex kupitia kiungo hiki\\. Code yangu ya Punguzo, ${agent.code}, itakuwa imeshajazwa na inakupa punguzo la TZS 10,000 kwenye ada ya usaili: http\\S+${link.replace("?", "\\?")}$`),
  )
  await page.getByRole("button", { name: "Kwa kikundi" }).click()
  expect(await whatsAppText(share)).toMatch(/^Wazazi, udahili wa Al-Rahmah Complex uko wazi\. .* inatoa punguzo la TZS 10,000 kwenye ada ya usaili: /)
  await page.getByRole("button", { name: "Fupi" }).click()
  expect(await whatsAppText(share)).toMatch(new RegExp(`^Al-Rahmah Complex: jaza fomu hapa, code ${agent.code} \\(punguzo TZS 10,000\\): `))
  await expect(page.getByRole("button", { name: "Nakili ujumbe" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Nakili kiungo" }).first()).toBeVisible()
})

test("reminders open /students/[id] where the agent sends via WhatsApp or copies the SMS message", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  const agent = await agentWithLogin()
  const ago = (days: number) => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date())
    const [y, m, d] = today.split("-").map(Number)
    return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10)
  }
  const farajiId = await studentLead({ name: "FARAJI OMARI SALUM", code: agent.code, createdAt: `${ago(23)} 09:00+03` })
  await studentLead({ name: "Daudi Mpya", code: agent.code, createdAt: `${ago(1)} 09:00+03` })
  await studentLead({ name: "Rehema Visited", code: agent.code, status: "Visited", createdAt: `${ago(30)} 09:00+03`, visitDate: ago(3) })
  await signInAgent(page, agent)

  await expect(page.getByRole("heading", { name: "Familia zako ziko wapi" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Wanaweza kukumbushwa (1)" })).toBeVisible()
  const remRow = page.getByRole("link", { name: /FARAJI OMARI SALUM/ })
  await expect(remRow).toContainText("Mkumbushe mzazi kuhusu usaili.")
  await remRow.click()
  await expect(page).toHaveURL(new RegExp(`/students/${farajiId}$`))

  const message =
    "Habari! Hongera kwa kumsajili Faraji Al-Rahmah Complex. Karibuni mtembelee shule muone mazingira. Kwa maswali, piga ofisi ya udahili: +255 673 526 644."
  await expect(page.getByText(message)).toBeVisible()
  expect(await whatsAppText(page.getByRole("link", { name: "Fungua WhatsApp" }))).toBe(message)
  await page.getByRole("button", { name: "Nakili ujumbe wa SMS" }).click()
  await expect(page.getByText("Ujumbe umenakiliwa. Utume kwa SMS kutoka simu yako.")).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(message)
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

test("the welcome greets only the login whose password was just set", async ({ page, context }) => {
  const agent = await agentWithLogin()
  await signInAgent(page, agent)
  const userId = await asSystem(async (sql) => (await sql.query<{ id: string }>("select id from auth.users where email = $1", [agent.email])).rows[0]?.id)
  if (!userId) throw new Error("no login for the fixture agent")
  const welcome = (value: string) => ({ name: "agent-welcome", value, domain: new URL(page.url()).hostname, path: "/home", httpOnly: true })

  // A greeting left for another login doesn't greet this one.
  await context.addCookies([welcome(randomUUID())])
  await page.reload()
  await expect(page.getByText(agent.code, { exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Umeidhinishwa!" })).toHaveCount(0)

  // Its own greets once; the button spends it.
  await context.addCookies([welcome(userId)])
  await page.reload()
  await expect(page.getByRole("heading", { name: "Umeidhinishwa!" })).toBeVisible()
  await page.getByRole("button", { name: "Ona Wanafunzi Niliowaleta" }).click()
  await expect(page.getByText(agent.code, { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole("heading", { name: "Umeidhinishwa!" })).toHaveCount(0)
})

test("without a session, /home and /discount-code/students send the agent to sign in under a note saying why", async ({ page }) => {
  await chooseLanguage(page.context(), "sw")
  await page.goto("/discount-code/students")
  await expect(page).toHaveURL(/\/auth\?from=home$/)
  await expect(page.getByText("Ingia uone wanafunzi uliowaleta.")).toBeVisible()
})

// The admission-year view (owner, 28 Nov 2026, prototype 93qdTgmXvcfSSBWa8Pw13G v3).
test("the agent sees this admission year first, opens last year from Miaka iliyopita, and picks a year on Home", async ({ page }) => {
  const current = currentAdmissionYear()
  const last = current - 1
  const agent = await agentWithLogin()
  const code = agent.code
  for (const name of ["Amani", "Bahati", "Chiku", "Daudi", "Eliya", "Fatuma"]) {
    await studentLead({ name: `${name} Mwaka`, code })
  }
  // Last year's students are the newest records, as after an import.
  await studentLead({ name: "Zawadi Jana", code, status: "Enrolled", year: last, visitDate: tanzaniaDaysAgo(300) })
  await studentLead({ name: "Yusufu Jana", code, status: "Declined", year: last, visitDate: tanzaniaDaysAgo(300) })
  // Each year has a family waiting 20 days; only this year's reminds.
  await studentLead({ name: "Gift Mwaka Ngoja", code, createdAt: `${tanzaniaDaysAgo(20)} 09:00+03` })
  await studentLead({ name: "Xavier Jana Ngoja", code, year: last, createdAt: `${tanzaniaDaysAgo(20)} 09:00+03` })

  await signInAgent(page, agent)
  const rows = page.locator("main .ag-list-card a.kit-row")

  // Students: this year's first five, Ona wote, and last year below.
  await page.goto("/students")
  await expect(page.getByRole("heading", { name: "Wanafunzi", exact: true })).toBeVisible()
  await expect(page.getByRole("main").getByText(String(current), { exact: true })).toBeVisible()
  await expect(rows).toHaveText([/Amani Mwaka/, /Bahati Mwaka/, /Chiku Mwaka/, /Daudi Mwaka/, /Eliya Mwaka/])
  const earlier = page.getByRole("region", { name: "Miaka iliyopita" })
  await expect(earlier.getByRole("link")).toHaveText([new RegExp(`${last}.*wanafunzi 3 · 1 wamejiunga`)])
  await page.getByRole("link", { name: "Ona wote (7)" }).click()
  await expect(rows).toHaveCount(7)
  await expect(page.getByRole("main")).not.toContainText("Jana")

  // Last year: its own list, a note and the way back.
  await earlier.getByRole("link", { name: new RegExp(String(last)) }).click()
  await expect(page).toHaveURL(new RegExp(`/students\\?year=${last}$`))
  await expect(page.getByRole("heading", { name: String(last) })).toBeVisible()
  await expect(rows).toHaveText([/Xavier Jana Ngoja/, /Yusufu Jana/, /Zawadi Jana/])
  await expect(page.getByText(`Hawa ni wanafunzi wa udahili wa ${last}.`)).toBeVisible()
  await page.getByRole("link", { name: `Rudi ${current}` }).click()
  await expect(page).toHaveURL(/\/students$/)

  // A search looks in every year and says each student's year.
  const search = page.getByRole("searchbox", { name: "Tafuta mwanafunzi" }).or(page.getByPlaceholder("Tafuta mwanafunzi"))
  await search.fill("jana")
  await search.press("Enter")
  await expect(rows).toHaveText([new RegExp(`Xavier Jana Ngoja.*${last}`), new RegExp(`Yusufu Jana.*${last}`), new RegExp(`Zawadi Jana.*${last}`)])

  // Home: this year's numbers and reminders; the chip picks last year.
  await page.goto("/home")
  const allApplied = page.getByRole("link", { name: /Waliojisajili wote/ })
  await expect(allApplied).toContainText("7")
  await expect(page.getByRole("heading", { name: "Wanaweza kukumbushwa (1)" })).toBeVisible()
  await page.getByRole("combobox", { name: "Mwaka wa udahili" }).click()
  await page.getByRole("option", { name: new RegExp(`^${last}`) }).click()
  await expect(page).toHaveURL(new RegExp(`/home\\?year=${last}$`))
  await expect(allApplied).toContainText("3")
  await expect(page.getByRole("heading", { name: "Wanaweza kukumbushwa (1)" })).toBeVisible()
  await allApplied.click()
  await expect(page).toHaveURL(new RegExp(`/students\\?year=${last}$`))
  await expect(rows).toHaveCount(3)
})
