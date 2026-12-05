import { expect, type Locator, type Page } from "@playwright/test"

// The Marketing Agents list and an agent's side sheet (#669), as the agent
// specs reach them: a row opens the sheet, named for the agent in capitals;
// the sheet's More holds Switch off, Retire, Remove sign-in and Delete.

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** An agent's row, found by the code: its name is "NAME, CODE: open the agent". */
export const agentRow = (page: Page, code: string) => page.getByRole("row", { name: new RegExp(`, ${escaped(code)}: open the agent$`) })

/** The open sheet of an agent. */
export const agentSheet = (page: Page, fullName: string) => page.getByRole("dialog", { name: fullName.toUpperCase(), exact: true })

/**
 * Opens the list searched for the agent's code (`status`: a status the list must show, such as retired) and returns their row.
 * Check the row before opening the sheet: an open sheet hides the list from the accessibility tree.
 */
export async function findAgent(page: Page, agent: { code: string }, status?: string): Promise<Locator> {
  await page.goto(`/staff/agents?q=${encodeURIComponent(agent.code)}${status ? `&status=${status}` : ""}`)
  const row = agentRow(page, agent.code)
  await expect(row).toBeVisible()
  return row
}

/** Opens the agent's sheet from the list searched for their code. */
export async function openAgent(page: Page, agent: { fullName: string; code: string }, status?: string): Promise<Locator> {
  await (await findAgent(page, agent, status)).click()
  const sheet = agentSheet(page, agent.fullName)
  await expect(sheet).toBeVisible()
  return sheet
}

/** Picks an item from the sheet's More. */
export async function moreAction(page: Page, sheet: Locator, fullName: string, item: string) {
  await sheet.getByRole("button", { name: `More for ${fullName.toUpperCase()}` }).click()
  await page.getByRole("dialog", { name: "More actions" }).getByRole("button", { name: item, exact: true }).click()
}
