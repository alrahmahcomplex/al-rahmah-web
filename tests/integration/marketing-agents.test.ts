import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { signUpAgent } from "@/lib/services/agent-sign-up"
import { approveAgent, listAgents, type MarketingAgent } from "@/lib/services/marketing-agents"

import { inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SECOND_MANAGER } from "../support/fixtures"

// The marketing-agent module against local Supabase: what public registration
// makes of a record (through sign-up with the secret key the Server Action
// holds; the sign-up decision table itself is tested in
// agent-email-claims.test.ts), and the list and approval signed in as each
// seeded role. Each test registers agents of its own, with numbers clear of
// the seeded +255 700 000 xxx fixtures and example.test emails. Agents are
// never deleted, so each run adds some; `npm run db:reset` clears them.

const SEEDED_PENDING = { code: "ZNM-401", fullName: "Zawadi Neema Mwakasege", phone: "+255700000401" }
const SEEDED_APPROVED = { code: "BJN-402", fullName: "Baraka Juma Njoroge", phone: "+255700000402" }

// A leading 7 keeps it clear of the seeded 700 000 numbers.
function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000)).padStart(8, "0")}`
}

// A name of its own, so a search finds only this test's agent.
function agentName() {
  return `Tumaini Agent ${randomUUID().slice(0, 8)}`
}

// An email of the test's own, at a domain that never receives mail.
function email() {
  return `tumaini-${randomUUID().slice(0, 8)}@example.test`
}

// Signs up as the Discount code page does, without a code to claim.
function signUp(fullName = agentName(), number = phone(), whatsapp: string | null = null, address = email()) {
  return signUpAgent(secretClient(), { fullName, phone: number, whatsapp, email: address, hasCode: false, code: null })
}

// A new Pending agent of the test's own, with their code.
async function register(fullName = agentName(), number = phone(), whatsapp: string | null = null) {
  const signedUp = await signUp(fullName, number, whatsapp)
  if (!signedUp.ok) throw new Error(`could not register ${fullName}: ${JSON.stringify(signedUp.error)}`)
  if (signedUp.data.kind !== "registered") throw new Error(`sign-up for ${fullName} answered ${signedUp.data.kind}`)
  return { code: signedUp.data.code, fullName, phone: number }
}

async function findAgent(code: string, as = MANAGER): Promise<MarketingAgent> {
  const list = await listAgents(await signedIn(as), { status: "all", query: code, page: 1 })
  if (!list.ok) throw new Error("list unavailable")
  const agent = list.data.agents.find((a) => a.code === code)
  if (!agent) throw new Error(`no agent ${code}`)
  return agent
}

describe("registration", () => {
  test("the same sign-up four times in parallel gives one agent and one code", async () => {
    const number = phone()
    const name = agentName()
    const address = email()
    const results = await Promise.all(Array.from({ length: 4 }, () => signUp(name, number, null, address)))
    const codes = results.map((r) => (r.ok && r.data.kind === "registered" ? r.data.code : null))
    expect(codes.every((code) => code !== null && code === codes[0])).toBe(true)

    const list = await listAgents(await signedIn(MANAGER), { query: number, page: 1 })
    expect(list.ok && list.data.total).toBe(1)
  })
})

describe("approval", () => {
  test("approving an Approved agent is refused as no-change, and the first approval stands", async () => {
    const agent = await register()
    const id = (await findAgent(agent.code)).id
    await approveAgent(await signedIn(MANAGER), id)
    const first = await findAgent(agent.code)

    expect(await approveAgent(await signedIn(SECOND_MANAGER), id)).toEqual({ ok: false, error: "no-change" })
    expect(await findAgent(agent.code)).toEqual(first)
  })

  test("Admissions Staff and the Accountant are refused, and the agent stays Pending", async () => {
    const agent = await register()
    const id = (await findAgent(agent.code)).id
    for (const person of [ADMISSIONS, ACCOUNTANT]) {
      expect(await approveAgent(await signedIn(person), id), person.roleName).toEqual({ ok: false, error: "forbidden" })
    }
    expect((await findAgent(agent.code)).status).toBe("Pending")
  })
})

describe("the table itself", () => {
  test("nobody writes to it directly: staff and the secret key are refused", async () => {
    for (const client of [await signedIn(MANAGER), secretClient()]) {
      const insert = await client.from("marketing_agents").insert({ full_name: "Direct", phone: "+255711000000", code: "DIR-001" })
      expect(insert.error).not.toBeNull()
      const update = await client.from("marketing_agents").update({ status: "Approved" }).eq("code", SEEDED_PENDING.code)
      expect(update.error).not.toBeNull()
      const remove = await client.from("marketing_agents").delete().eq("code", SEEDED_PENDING.code)
      expect(remove.error).not.toBeNull()
    }
  })

  test("the code, the phone and an approval never change once set", async () => {
    const attempt = (statement: string) =>
      inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        await sql.query(statement)
      })
    await expect(attempt(`update public.marketing_agents set code = 'NEW-001' where code = '${SEEDED_PENDING.code}'`)).rejects.toThrow(/agent_locked/)
    await expect(attempt(`update public.marketing_agents set phone = '+255711000001' where code = '${SEEDED_PENDING.code}'`)).rejects.toThrow(/agent_locked/)
    await expect(
      attempt(`update public.marketing_agents set status = 'Pending', approved_at = null, approved_by = null where code = '${SEEDED_APPROVED.code}'`),
    ).rejects.toThrow(/agent_locked/)
  })
})
