import { randomInt } from "node:crypto"

import { expect, test } from "./staff-test"

import { asSystem } from "../tests/support/db"
import { registerPendingAgent } from "../tests/support/agents"
import { MANAGER } from "../tests/support/fixtures"
import { signInOnce } from "./log-in"

// Edit mode on the Marketing Agents table (#822): a name, which its code
// follows, and a discount, which needs a reason, checked, saved and still
// there after a reload. How it treats a colleague's change, refusals and
// leaving is Interviews' own mode, covered by interviews-edit.spec.ts.

const letters = (count: number) => Array.from({ length: count }, () => String.fromCharCode(65 + randomInt(26))).join("")

test("a name and a discount change in the table, wait for the Save check and its reason, and are saved", async ({ page }) => {
  const [first, last] = [`A${letters(6)}`, `C${letters(6)}`]
  const agent = await registerPendingAgent({ fullName: `${first} BAKARI ${last}`, phone: `07${String(randomInt(0, 1e8)).padStart(8, "0")}` })
  const name = `${first} ZUBERI ${last}`
  const code = `AZC-${agent.code.slice(4)}`
  const cell = (key: string) => page.locator(`tr[data-row="${agent.id}"] [data-cell="${key}"]`)
  const type = async (key: string, text: string) => {
    await cell(key).click()
    await cell(key).getByRole("textbox").fill(text)
    await page.keyboard.press("Enter")
  }

  await signInOnce(page, MANAGER.email, MANAGER.password)
  await page.goto(`/staff/agents?q=${first}`)
  await expect(page.locator("tr[data-row]")).toHaveCount(1)
  await page.getByRole("button", { name: "Edit the table" }).click()
  await type("agent", name.toLowerCase())
  await expect(cell("agent")).toContainText(name)
  await expect(cell("code")).toContainText(code)
  await type("discount", "7000")

  const bar = page.getByRole("region", { name: "Changes not saved" })
  await bar.getByRole("button", { name: "Save changes" }).click()
  const check = page.getByRole("dialog", { name: "Check your 3 changes" })
  await expect(check).toContainText(`Follows the name. ${agent.code} stops working.`)
  const save = check.getByRole("button", { name: "Save 3 changes" })
  await expect(save).toBeDisabled()
  await check.getByRole("textbox", { name: "Reason" }).fill("A sample reason")
  await save.click()
  await expect(page.getByText("3 changes saved.", { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(bar).toHaveCount(0)

  await page.reload()
  await expect(cell("agent")).toContainText(name)
  await expect(cell("code")).toContainText(code)
  await expect(cell("discount")).toContainText("7,000")
  const saved = await asSystem(async (sql) => (await sql.query("select a.full_name, a.code, (select d.reason from public.discount_amount_changes d where d.agent_id = a.id) as reason from public.marketing_agents a where a.id = $1", [agent.id])).rows[0])
  expect(saved).toEqual({ full_name: name, code, reason: "A sample reason" })
})
