import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { getAgentInvites, sendAgentInvite, setAgentEmail, type AgentInviteSender } from "@/lib/services/agent-invites"
import { confirmEmailClaim, getEmailClaimQueue, getSignUpNotes } from "@/lib/services/agent-email-claims"
import { signUpAgent, type SignUp } from "@/lib/services/agent-sign-up"
import { createAgent } from "@/lib/services/marketing-agents"
import { createLead } from "@/lib/services/leads"
import { setLeadReferralCode } from "@/lib/services/referral"
import { tanzaniaToday } from "@/lib/school-calendar"

import { asSystem, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// Sign-up with an email and claiming an existing Discount code (#193), Seam 1:
// the services against local Supabase, every row of the decision table, the
// queue's Confirm, Reject and Save and send invite, competing claims, the
// automatic rejection, and that a stored email is never overwritten. Every
// agent is the test's own, with invented names, numbers and example.test
// emails; the invite sender is stubbed, so nothing is mailed.

const REDIRECT = "http://localhost:3100/discount-code/set-password"

function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000)).padStart(8, "0")}`
}

function email(label: string) {
  return `${label}-${randomUUID().slice(0, 8)}@example.test`
}

const asE164 = (local: string) => `+255${local.slice(1)}`

const sent: AgentInviteSender = async () => ({ error: null })

// An Approved agent the Manager created, as an imported agent arrives: with
// no email unless one is given.
async function existingAgent(address: string | null = null) {
  const fullName = `Zawadi Claim ${randomUUID().slice(0, 8)}`
  const number = phone()
  const created = await createAgent(await signedIn(MANAGER), { fullName, phone: number, whatsapp: "", email: address ?? "", code: "" })
  if (!created.ok || created.data.kind !== "created") throw new Error(`could not create: ${JSON.stringify(created)}`)
  return { id: created.data.agent.id, code: created.data.agent.code, fullName, phone: number }
}

function signUp(change: Partial<SignUp>): Promise<ReturnType<typeof signUpAgent> extends Promise<infer R> ? R : never> {
  return signUpAgent(secretClient(), {
    fullName: `Amani Mpya ${randomUUID().slice(0, 6)}`,
    phone: phone(),
    whatsapp: null,
    email: email("new"),
    hasCode: false,
    code: null,
    ...change,
  })
}

async function outcome(change: Partial<SignUp>) {
  const result = await signUp(change)
  if (!result.ok) throw new Error(`sign-up refused: ${JSON.stringify(result.error)}`)
  return result.data
}

async function db<T>(query: string, params: unknown[]): Promise<T[]> {
  return inRolledBackTransaction(async (sql) => (await sql.query(query, params)).rows as T[])
}

const claimsOf = (agentId: string) =>
  db<{ id: string; claim_id: string | null; outcome: string; full_name: string | null; email: string | null; decided_by: string | null }>(
    "select id, claim_id, outcome, full_name, email, decided_by from public.agent_email_claims where agent_id = $1 order by created_at, id",
    [agentId],
  )

const storedEmail = async (agentId: string) =>
  (await db<{ email: string | null }>("select email from public.marketing_agents where id = $1", [agentId]))[0].email

const agentsWithPhone = (local: string) =>
  db<{ id: string; full_name: string; code: string; status: string; email: string | null; typed_code: string | null }>(
    "select id, full_name, code, status, email, typed_code from public.marketing_agents where phone = $1",
    [asE164(local)],
  )

async function stateOf(agentId: string) {
  const invites = await getAgentInvites(await signedIn(MANAGER), [agentId])
  if (!invites.ok) throw new Error(invites.error)
  return invites.data.get(agentId)?.state ?? null
}

async function queueEntry(agentId: string) {
  const queue = await getEmailClaimQueue(await signedIn(MANAGER))
  if (!queue.ok) throw new Error(queue.error)
  return queue.data.find((entry) => entry.agentId === agentId) ?? null
}

// A waiting claim on a fresh imported agent, by the agent's own phone.
async function claimed() {
  const agent = await existingAgent()
  const address = email("claim")
  const typedName = `${agent.fullName} Mwenyewe`
  expect(await outcome({ fullName: typedName, phone: agent.phone, email: address, hasCode: true, code: agent.code.toLowerCase() })).toEqual({
    kind: "claimed",
    code: agent.code,
  })
  return { agent, address, typedName }
}

describe("the sign-up form", () => {
  test("9. a typed code another agent holds, or that leads carry, is never adopted and is flagged", async () => {
    const holder = await existingAgent()
    const who = { phone: phone(), code: holder.code }
    const done = await outcome(who)
    expect(done.kind === "registered" && done.code).not.toBe(holder.code)
    const [agent] = await agentsWithPhone(who.phone)
    expect(agent.typed_code).toBe(holder.code)

    const lead = await createLead(await signedIn(ADMISSIONS), {
      guardian: { contact: { fullName: "Claim Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` } },
      student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 4", enrollmentYear: Number(tanzaniaToday().slice(0, 4)) + 1, dayOrBoarding: "Day" },
      start: { kind: "walk-in", visitDate: tanzaniaToday() },
    })
    if (!lead.ok) throw new Error(JSON.stringify(lead.error))
    expect((await setLeadReferralCode(await signedIn(ADMISSIONS), lead.data.leadId, holder.code)).ok).toBe(true)

    const notes = await getSignUpNotes(await signedIn(MANAGER), [agent.id])
    expect(notes.ok && notes.data.get(agent.id)).toEqual({
      typedCode: holder.code,
      holder: { id: holder.id, fullName: holder.fullName, code: holder.code },
      retiredHolder: false,
      leadCount: 1,
    })
  })

  test("sign-up and claiming are refused while agent access is off", async () => {
    const agent = await existingAgent()
    const answers = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("select public.set_agent_access(false)")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })])
      const call = (hasCode: boolean, local: string, code: string | null) =>
        sql.query<{ answer: unknown }>("select public.sign_up_marketing_agent('Amani Off', $1, null, $2, $3, $4) as answer", [
          local, email("off"), hasCode, code,
        ])
      const fresh = phone()
      const answers = [(await call(false, fresh, null)).rows[0].answer, (await call(true, agent.phone, agent.code)).rows[0].answer]
      const made = await sql.query("select 1 from public.marketing_agents where phone = $1", [asE164(fresh)])
      const claims = await sql.query("select 1 from public.agent_email_claims where agent_id = $1", [agent.id])
      return { answers, made: made.rowCount, claims: claims.rowCount }
    })
    expect(answers).toEqual({ answers: [{ outcome: "access_off" }, { outcome: "access_off" }], made: 0, claims: 0 })
  })

  test("7. already joined: sign in; nothing is read from or written to the stored email", async () => {
    const address = email("joined")
    const agent = await existingAgent(address)
    const login = await secretClient().auth.admin.createUser({ email: address, password: "fixture-password", email_confirm: true })
    if (login.error) throw new Error(login.error.message)

    expect(await outcome({ phone: agent.phone, email: email("typed"), hasCode: true, code: agent.code })).toEqual({ kind: "joined" })
    expect(await storedEmail(agent.id)).toBe(address)
    expect(await claimsOf(agent.id)).toEqual([])
  })

  test("an email staff or another agent uses gets the neutral reply, on both paths", async () => {
    const agent = await existingAgent()
    expect(await outcome({ email: MANAGER.email })).toEqual({ kind: "email_unusable" })
    expect(await outcome({ phone: agent.phone, email: MANAGER.email, hasCode: true, code: agent.code })).toEqual({ kind: "email_unusable" })
    const taken = email("taken")
    await existingAgent(taken)
    expect(await outcome({ email: taken.toUpperCase() })).toEqual({ kind: "email_unusable" })
    expect(await claimsOf(agent.id)).toEqual([])
  })
})

describe("the Manager's queue", () => {
  test("Confirm saves the claimed email, auto-rejects competing claims, and the invite goes out", async () => {
    const { agent, address } = await claimed()
    await outcome({ phone: agent.phone, email: email("rival"), hasCode: true, code: agent.code })
    const [first, second] = (await queueEntry(agent.id))!.claims

    const manager = await signedIn(MANAGER)
    expect(await confirmEmailClaim(manager, first.id)).toEqual({ ok: true, data: { agentId: agent.id, email: address } })
    expect(await storedEmail(agent.id)).toBe(address)
    expect((await claimsOf(agent.id)).filter((row) => row.claim_id)).toEqual([
      expect.objectContaining({ claim_id: first.id, outcome: "confirmed", email: address, decided_by: MANAGER.id }),
      expect.objectContaining({ claim_id: second.id, outcome: "auto_rejected", email: null, decided_by: MANAGER.id }),
    ])
    expect(await queueEntry(agent.id)).toBeNull()
    expect(await stateOf(agent.id)).toBe("invite_not_sent")

    expect(await sendAgentInvite(manager, sent, agent.id, REDIRECT, { expectedEmail: address })).toEqual({
      ok: true,
      data: { email: address, resend: false },
    })
    expect(await stateOf(agent.id)).toBe("invited")
    expect(await confirmEmailClaim(manager, second.id)).toEqual({ ok: false, error: { kind: "already-decided" } })
  })

  test("Confirm never overwrites an email the record got some other way", async () => {
    const { agent } = await claimed()
    const [claim] = (await queueEntry(agent.id))!.claims
    const manager = await signedIn(MANAGER)
    const meanwhile = email("meanwhile")
    expect((await setAgentEmail(manager, agent.id, meanwhile)).ok).toBe(true)

    expect(await confirmEmailClaim(manager, claim.id)).toEqual({ ok: false, error: { kind: "has-email" } })
    expect(await storedEmail(agent.id)).toBe(meanwhile)
  })

  test("only approvers decide; claims refuse updates and deletes", async () => {
    const { agent } = await claimed()
    const [claim] = (await queueEntry(agent.id))!.claims
    expect(await confirmEmailClaim(await signedIn(ADMISSIONS), claim.id)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await getEmailClaimQueue(await signedIn(ADMISSIONS))).toMatchObject({ ok: true })

    await expect(
      asSystem((sql) => sql.query("update public.agent_email_claims set email = 'x@example.test' where id = $1", [claim.id])),
    ).rejects.toThrow("update_refused")
    await expect(asSystem((sql) => sql.query("delete from public.agent_email_claims where id = $1", [claim.id]))).rejects.toThrow()
  })
})

describe("claiming an agent imported with no mobile (#463)", () => {
  test("an agent with a stored mobile is still matched by phone, and keeps it", async () => {
    const agent = await existingAgent()
    expect(await outcome({ fullName: agent.fullName, phone: phone(), email: email("phone"), hasCode: true, code: agent.code })).toEqual({
      kind: "phone_mismatch",
    })
  })
})
