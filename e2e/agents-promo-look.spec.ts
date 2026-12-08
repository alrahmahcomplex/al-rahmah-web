import { randomInt, randomUUID } from "node:crypto"

import { type Locator, type Page } from "@playwright/test"

import { registerPendingAgent } from "../tests/support/agents"
import { secretClient, signedIn } from "../tests/support/db"
import { MANAGER } from "../tests/support/fixtures"
import { agentRow, moreAction, openAgent } from "./agents-list"
import { axeProblems } from "./axe"
import { signInOnce } from "./log-in"
import { expect, test } from "./staff-test"

// Marketing Agents, its import, Promo codes and WhatsApp groups in the kit
// (#330). Each opens in the new shell. Axe (@nightly) on each screen and on
// each sheet a Manager can open, at desktop and phone widths; every sheet
// closes again unsaved. Set R8_SHOTS to a folder to keep a capture of each.

// The seeded Approved agent, whose sheet carries every action but Approve.
const SEEDED = "BARAKA JUMA NJOROGE"
const SEEDED_CODE = "BJN-402"
const SEEDED_ID = "a4a4a4a4-0000-4000-8000-000000000002"

async function open(page: Page, url: string) {
  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto(url)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.locator('[data-shell="new"][data-live]')).toBeVisible()
}

async function shot(page: Page, name: string) {
  const folder = process.env.R8_SHOTS
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true })
}

/** Axe inside the open sheet, then Escape, which closes it unsaved; `under` sheets stay open beneath it. */
async function checkSheet(page: Page, name: string | RegExp | Locator, file: string, under = 0) {
  const sheet = typeof name === "string" || name instanceof RegExp ? page.getByRole("dialog", { name }) : name
  await expect(sheet).toBeVisible()
  // The pointer rests where the opener was; a row's hover tint under it is not what the sheet looks like.
  await page.mouse.move(0, 0)
  expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
  await shot(page, file)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(under)
}

async function newPromo(): Promise<string> {
  const code = `LOOK${randomInt(1000, 9999)}${randomUUID().slice(0, 2).toUpperCase()}`
  const { error } = await (await signedIn(MANAGER)).rpc("create_promo_code", { name: `Look ${code}`, code, amount: 20_000, ends_on: null, note: null })
  if (error) throw new Error(`setup failed: ${error.message}`)
  return code
}

/** An Approved agent with no email who then claims one at sign-up, as the queue shows (#193). */
async function waitingClaim(): Promise<{ fullName: string; code: string }> {
  const fullName = `Look Claim ${randomUUID().slice(0, 6)}`
  // A leading 7 keeps it clear of the seeded 700 000 numbers.
  const phone = `07${String(randomInt(10_000_000, 100_000_000))}`
  const { data, error } = await (await signedIn(MANAGER)).rpc("create_marketing_agent", { full_name: fullName, phone, whatsapp: "", email: "", code: "" })
  const made = data as { outcome: string; agent: { code: string } } | null
  if (error || made?.outcome !== "created") throw new Error(`setup failed: ${JSON.stringify(error ?? made)}`)
  const claim = await secretClient().rpc("sign_up_marketing_agent", {
    full_name: fullName,
    phone,
    whatsapp: "",
    email: `look-claim-${randomUUID().slice(0, 8)}@example.test`,
    has_code: true,
    code: made.agent.code,
  })
  if (claim.error) throw new Error(`setup failed: ${claim.error.message}`)
  return { fullName, code: made.agent.code }
}

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
    })

    test("Marketing Agents, an agent's sheet and the sheets it opens", { tag: "@nightly" }, async ({ page }) => {
      await open(page, "/staff/agents")
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `agents-${width}`)

      await page.getByRole("button", { name: "Add agent" }).first().click()
      await checkSheet(page, "Add agent", `agents-add-${width}`)
      await page.getByRole("button", { name: /^Filter by Discount/ }).click()
      await page.getByRole("button", { name: "Change the standard discount" }).click()
      await checkSheet(page, "Standard discount", `agents-standard-${width}`)

      await page.getByLabel("Search agents by name, code or mobile").fill(SEEDED_CODE)
      await agentRow(page, SEEDED_CODE).click()
      const sheet = page.getByRole("dialog", { name: SEEDED, exact: true })
      await expect(sheet).toBeVisible()
      await page.mouse.move(0, 0)
      expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
      await shot(page, `agents-sheet-${width}`)

      await sheet.getByRole("button", { name: "Edit agent" }).click()
      const edit = page.getByRole("dialog", { name: `Edit ${SEEDED}` })
      await expect(edit.getByLabel("Full name")).toBeVisible()
      expect(await axeProblems(page, '[role="dialog"]')).toEqual([])
      await shot(page, `agents-edit-${width}`)
      await edit.getByRole("button", { name: "Back" }).click()

      await sheet.getByRole("button", { name: `Change the interview discount for ${SEEDED}` }).click()
      await checkSheet(page, page.getByRole("dialog", { name: SEEDED, exact: true }).filter({ has: page.getByRole("button", { name: "Save" }) }), `agents-discount-${width}`, 1)
      await moreAction(page, sheet, SEEDED, "Switch off")
      await checkSheet(page, `Switch off ${SEEDED}?`, `agents-switch-off-${width}`, 1)
      await moreAction(page, sheet, SEEDED, "Retire")
      await checkSheet(page, `Retire ${SEEDED}?`, `agents-retire-${width}`, 1)
    })

    test("an agent's record, its Details and a student's sheet", { tag: "@nightly" }, async ({ page }) => {
      // The seeded agent's student, ADMSN-90431 Asha Referral, applying for 2027
      // (supabase/seeds/40_agents.sql): the year is pinned, as the default moves on 1 June.
      await open(page, `/staff/agents/${SEEDED_ID}?year=2027`)
      await expect(page.getByRole("row", { name: /^ASHA REFERRAL, ADMSN-90431: open the student$/ })).toBeVisible()
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `agent-record-${width}`)
      await page.getByRole("button", { name: "Details" }).filter({ visible: true }).click()
      await checkSheet(page, page.getByRole("dialog", { name: SEEDED, exact: true }), `agent-record-details-${width}`)
      await page.getByRole("row", { name: /^ASHA REFERRAL, ADMSN-90431: open the student$/ }).click()
      await checkSheet(page, "ASHA REFERRAL", `agent-record-student-${width}`)
    })

    test("Approve on a Pending agent's sheet", { tag: "@nightly" }, async ({ page }) => {
      const fullName = `Look Pending ${randomUUID().slice(0, 6)}`
      const { code } = await registerPendingAgent({ fullName, phone: `07${String(randomInt(10_000_000, 100_000_000))}` })
      await signInOnce(page, MANAGER.email, MANAGER.password)
      const sheet = await openAgent(page, { fullName, code })
      await sheet.getByRole("button", { name: "Approve", exact: true }).click()
      await checkSheet(page, `Approve ${fullName.toUpperCase()}?`, `agents-approve-${width}`, 1)
    })

    test("Send invites on the title line", { tag: "@nightly" }, async ({ page }) => {
      // playwright.config.ts sets the invite budget, so the sheet can offer a batch.
      await open(page, "/staff/agents?account=not-invited")
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `agents-not-invited-${width}`)
      await page.getByRole("button", { name: "Send invites" }).click()
      await checkSheet(page, /^(Send invites|No invites)/, `agents-send-invites-${width}`)
    })

    test("an email claim in the agent's sheet, and Save and send invite", { tag: "@nightly" }, async ({ page }) => {
      const agent = await waitingClaim()
      const name = agent.fullName.toUpperCase()
      await open(page, "/staff/agents?account=claim")
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `agents-claims-${width}`)
      await agentRow(page, agent.code).click()
      const sheet = page.getByRole("dialog", { name, exact: true })
      await expect(sheet.getByText("Email claim", { exact: true })).toBeVisible()
      await sheet.getByRole("button", { name: `Save and send invite for ${name}` }).click()
      await checkSheet(page, `Save and send invite for ${name}`, `agents-claim-send-${width}`, 1)
    })

    test("Import agents", { tag: "@nightly" }, async ({ page }) => {
      await open(page, "/staff/agents/import")
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `import-${width}`)
    })

    test("Promo codes and its sheets", { tag: "@nightly" }, async ({ page }) => {
      const code = await newPromo()
      await open(page, "/staff/promo-codes")
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `promo-${width}`)
      await page.getByRole("button", { name: "New Promo code" }).click()
      await checkSheet(page, "New Promo code", `promo-new-${width}`)
      await page.getByRole("row", { name: `Open ${code}` }).click()
      const sheet = page.getByRole("dialog", { name: code })
      await sheet.getByText("More options").click()
      await sheet.getByRole("button", { name: "Pause code" }).click()
      await checkSheet(page, code, `promo-edit-${width}`)
    })

    test("WhatsApp groups", { tag: "@nightly" }, async ({ page }) => {
      await open(page, "/staff/group-links")
      expect(await axeProblems(page)).toEqual([])
      await shot(page, `groups-${width}`)
    })
  })
}

test("the five screens open in the new shell", async ({ page }) => {
  for (const url of ["/staff/agents", `/staff/agents/${SEEDED_ID}`, "/staff/agents/import", "/staff/promo-codes", "/staff/group-links"]) await open(page, url)
})
