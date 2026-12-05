import { randomInt, randomUUID } from "node:crypto"

import { type Page } from "@playwright/test"
import { expect, test } from "./staff-test"

import { asSystem, signedIn } from "../tests/support/db"
import { MANAGER, type FixtureStaff } from "../tests/support/fixtures"
import { agentRow } from "./agents-list"
import { signInOnce } from "./log-in"

// Invite batches (#192, #669) end to end: the Manager sends a batch from the
// list of one import of the test's own, with invented names and example.test
// emails, so the batch never reaches another test's agents. The emails land in
// local Mailpit.

const MAILPIT = "http://127.0.0.1:55424"

async function signInStaff(page: Page, person: FixtureStaff) {
  await signInOnce(page, person.email, person.password)
  await expect(page).toHaveURL(/\/staff$/)
}

type Imported = { id: string; fullName: string; code: string; email: string | null }

// Imports one Approved agent per entry through the Manager's import, as the
// import screen does, and answers the import's id and its agents.
async function importAgents(emails: (string | null)[]): Promise<{ importBatchId: string; agents: Imported[] }> {
  const stem = `Batch ${randomUUID().slice(0, 8)}`
  const rows = emails.map((email, i) => ({
    sheet_row: i + 2,
    code: `E${String.fromCharCode(65 + randomInt(0, 26), 65 + randomInt(0, 26))}-${randomInt(100, 900) + i}`,
    full_name: `${stem} Agent ${i + 1}`,
    phone: `+2557${String(randomInt(10_000_000, 100_000_000))}`,
    whatsapp: null,
    email,
  }))
  const manager = await signedIn(MANAGER)
  const checked = await manager.rpc("check_agent_import", { rows })
  if (checked.error) throw new Error(checked.error.message)
  const verdicts = new Map((checked.data as { sheet_row: number; verdict: unknown }[]).map((row) => [row.sheet_row, row.verdict]))
  const done = await manager.rpc("confirm_agent_import", {
    file_name: `${stem}.csv`,
    row_count: rows.length,
    rows: rows.map((row) => ({ ...row, expected: verdicts.get(row.sheet_row) })),
  })
  const answer = done.data as { outcome: string; batch_id: string } | null
  if (done.error || answer?.outcome !== "imported") throw new Error(`could not import: ${JSON.stringify(done.error ?? answer)}`)
  const ids = await asSystem(async (sql) => {
    const { rows: found } = await sql.query<{ id: string; full_name: string }>(
      "select id, full_name from public.marketing_agents where import_batch_id = $1",
      [answer.batch_id],
    )
    return new Map(found.map((row) => [row.full_name, row.id]))
  })
  return { importBatchId: answer.batch_id, agents: rows.map((row) => ({ id: ids.get(row.full_name)!, fullName: row.full_name, code: row.code, email: row.email })) }
}

// An invite to `email` sent two hours ago, so the batch skips the agent.
async function invitedRecently(agentId: string, email: string) {
  await asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string }>(
      "insert into public.agent_events (agent_id, kind, result, email, created_at) values ($1, 'invite', 'started', $2, now() - interval '2 hours') returning id",
      [agentId, email],
    )
    await sql.query(
      "insert into public.agent_events (agent_id, kind, result, attempt_id, email, created_at) values ($1, 'invite', 'sent', $2, $3, now() - interval '2 hours')",
      [agentId, rows[0].id, email],
    )
  })
}

async function mailCount(email: string) {
  const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
  return ((await search.json()) as { messages: unknown[] }).messages.length
}

test("Send invites goes to one import's waiting agents; its toast counts them, and a failed invite shows in the Account column", async ({ page }) => {
  const suffix = randomUUID().slice(0, 8)
  const emails = [`sent-a-${suffix}@example.test`, `sent-b-${suffix}@example.test`, `refused-${suffix}@exa_mple.test`, null, `recent-${suffix}@example.test`]
  const { importBatchId, agents } = await importAgents(emails)
  // The third address passes the import but Auth refuses it: no underscore
  // is allowed in a domain.
  const [sentA, sentB, refused, noEmail, recent] = agents
  await invitedRecently(recent.id, recent.email!)

  await signInStaff(page, MANAGER)
  // The Import page's link: the list shows that import's agents (#669).
  await page.goto(`/staff/agents?import=${importBatchId}`)
  await expect(page.getByText(/Filtered by .*Agents created by the import of/)).toBeVisible()
  await expect(page.getByRole("table", { name: "Marketing Agents" }).getByRole("rowheader")).toHaveCount(5)
  await expect(agentRow(page, sentA.code)).toContainText("Not invited")
  await expect(agentRow(page, noEmail.code)).toContainText("No email")
  await expect(agentRow(page, recent.code)).toContainText("Invite sent")

  await page.getByRole("button", { name: "Send invites" }).click()
  const dialog = page.getByRole("dialog", { name: "Send invites to 3 agents?" })
  await expect(dialog).toContainText("Approved agents with an email and no invite yet.")
  await expect(dialog).toContainText(/Today: \d+ of 99980 emails left\./)
  await dialog.getByRole("button", { name: "Send 3 invites" }).click()

  // Each invite goes through local Auth and Mailpit, one at a time; the toast is the only result.
  await expect(page.getByText("Invites: 2 sent, 1 failed.")).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toBeHidden()
  await expect.poll(() => mailCount(sentA.email!), { timeout: 15_000 }).toBe(1)
  await expect.poll(() => mailCount(sentB.email!), { timeout: 15_000 }).toBe(1)
  expect(await mailCount(recent.email!)).toBe(0)

  // Read from the database, so a reload shows the same.
  await page.reload()
  await expect(agentRow(page, refused.code)).toContainText("Invite failed")
  await expect(agentRow(page, sentA.code)).toContainText("Invite sent")
  await expect(agentRow(page, sentB.code)).toContainText("Invite sent")
  // The count is who the next batch would pick: the failed first invite is still waiting for one (#675 review).
  await page.getByRole("button", { name: "Send invites" }).click()
  await expect(page.getByRole("dialog", { name: "Send invites to 1 agent?" })).toBeVisible()
  await page.keyboard.press("Escape")

  // Cleared, the import filter no longer narrows the count: Send invites counts every waiting agent the list holds.
  await page.getByRole("button", { name: "Clear filters" }).first().click()
  await expect(page).not.toHaveURL(/import=/)
  await page.getByRole("button", { name: "Send invites" }).click()
  await expect(page.getByRole("dialog", { name: /^Send invites to \d+ agents?\?$/ })).toBeVisible()
})
