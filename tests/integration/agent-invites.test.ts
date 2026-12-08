import { randomInt, randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"
import type { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  getAgentInvites,
  sendAgentInvite,
  setAgentEmail,
  type AgentInviteSender,
} from "@/lib/services/agent-invites"
import { changeAgentStatus, createAgent } from "@/lib/services/marketing-agents"

import { inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER, SEEDED_AGENT } from "../support/fixtures"

// Invites, account states and email edits (#191) against local Supabase, with
// the email sender stubbed so nothing is mailed. Every agent here is the
// test's own, with invented names, numbers and example.test emails.

const REDIRECT = "http://localhost:3100/discount-code/set-password"

function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000)).padStart(8, "0")}`
}

function email(label: string) {
  return `${label}-${randomUUID().slice(0, 8)}@example.test`
}

async function manager() {
  return signedIn(MANAGER)
}

async function approvedAgent(address: string | null): Promise<{ id: string; code: string; fullName: string }> {
  const fullName = `Neema Invite ${randomUUID().slice(0, 8)}`
  const created = await createAgent(await manager(), {
    fullName,
    phone: phone(),
    whatsapp: "",
    email: address ?? "",
    code: "",
  })
  if (!created.ok || created.data.kind !== "created") throw new Error(`could not create: ${JSON.stringify(created)}`)
  return { id: created.data.agent.id, code: created.data.agent.code, fullName }
}

// A sender that answers `error` and remembers what it was asked to send.
function stubSender(error: { message: string; status?: number; code?: string } | null = null) {
  return vi.fn<AgentInviteSender>(async () => ({ error }))
}

// The real sender's invite, through local Auth, so a login exists as it would.
const realSender: AgentInviteSender = async (address, redirectTo) => {
  const { error } = await secretClient().auth.admin.inviteUserByEmail(address, { redirectTo, data: { kind: "agent" } })
  return { error: error ? { message: error.message, status: error.status, code: error.code } : null }
}

// The recorded outcome of each invite attempt, oldest first.
async function events(agentId: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ result: string; error_code: string | null; email: string; created_by: string | null }>(
      `select result, error_code, email, created_by from public.agent_events
       where agent_id = $1 and kind = 'invite' and result <> 'started' order by created_at`,
      [agentId],
    )
    return rows
  })
}

async function storedEmail(agentId: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ email: string }>("select email from public.marketing_agents where id = $1", [agentId])
    return rows[0].email
  })
}

async function loginEmail(userId: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ email: string }>("select email from auth.users where id = $1", [userId])
    return rows[0]?.email ?? null
  })
}

// An Approved agent who has joined: a login with a password, linked by email.
async function joinedAgent(label: string) {
  const address = email(label)
  const agent = await approvedAgent(address)
  const login = await secretClient().auth.admin.createUser({ email: address, password: "fixture-password", email_confirm: true })
  if (login.error || !login.data.user) throw new Error(`could not create the login: ${login.error?.message}`)
  return { ...agent, address, userId: login.data.user.id }
}

async function stateOf(client: SupabaseClient, agentId: string) {
  const invites = await getAgentInvites(client, [agentId])
  if (!invites.ok) throw new Error(invites.error)
  return invites.data.get(agentId)?.state ?? null
}

// Runs `work` in a rolled-back transaction as the signed-in `userId`, the way
// an RPC call from their session runs.
async function asUser<T>(userId: string, work: (sql: Client) => Promise<T>): Promise<T> {
  return inRolledBackTransaction(async (sql) => {
    await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })])
    await sql.query("set local role authenticated")
    return work(sql)
  })
}

async function userIdOf(staffId: string) {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [staffId])
    return rows[0].user_id
  })
}

describe("sending an invite", () => {
  test("refused, and nothing sent, for an agent who is Pending, switched off, retired, without email or already joined", async () => {
    const send = stubSender()
    const client = await manager()

    // Pending, in a rolled-back transaction, so no other test sees the Pending count move.
    const pending = asUser(await userIdOf(MANAGER.id), async (sql) => {
      await sql.query("reset role")
      await sql.query("select public.set_audit_actor('system')")
      const { rows } = await sql.query<{ id: string }>(
        "insert into public.marketing_agents (full_name, phone, code, email) values ('Pending Invitee', $1, $2, $3) returning id",
        [`+2557${randomInt(10_000_000, 99_999_999)}`, `PND-${randomInt(100, 1000)}`, email("pending")],
      )
      await sql.query("set local role authenticated")
      return sql.query("select * from public.prepare_agent_invite($1)", [rows[0].id])
    })
    await expect(pending).rejects.toThrow("not_approved")

    const off = await approvedAgent(email("switched-off"))
    const switched = await changeAgentStatus(client, off.id, "switch-off", "Testing invites")
    expect(switched.ok).toBe(true)
    expect(await sendAgentInvite(client, send, off.id, REDIRECT)).toMatchObject({ ok: false, error: { kind: "switched-off" } })

    const retired = await approvedAgent(email("retired"))
    expect((await changeAgentStatus(client, retired.id, "retire", "Testing invites")).ok).toBe(true)
    expect(await sendAgentInvite(client, send, retired.id, REDIRECT)).toMatchObject({ ok: false, error: { kind: "retired" } })

    const noEmail = await approvedAgent(null)
    expect(await sendAgentInvite(client, send, noEmail.id, REDIRECT)).toMatchObject({ ok: false, error: { kind: "no-email" } })

    expect(await sendAgentInvite(client, send, SEEDED_AGENT.id, REDIRECT)).toMatchObject({ ok: false, error: { kind: "already-joined" } })

    expect(send).not.toHaveBeenCalled()
  })

  test("refused for staff without agents.approve, and for the seeded agent", async () => {
    const agent = await approvedAgent(email("no-permission"))
    const send = stubSender()

    expect(await sendAgentInvite(await signedIn(ADMISSIONS), send, agent.id, REDIRECT)).toMatchObject({
      ok: false,
      error: { kind: "forbidden" },
    })
    expect(await sendAgentInvite(await signedIn(SEEDED_AGENT), send, agent.id, REDIRECT)).toMatchObject({
      ok: false,
      error: { kind: "forbidden" },
    })
    expect(send).not.toHaveBeenCalled()
    expect(await events(agent.id)).toEqual([])
  })
})

describe("editing an agent's email", () => {
  test("before joining, the unused login goes and the next invite goes to the new address", async () => {
    const client = await manager()
    const agent = await approvedAgent(email("first-address"))
    expect((await sendAgentInvite(client, realSender, agent.id, REDIRECT)).ok).toBe(true)
    const firstLogin = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ user_id: string | null }>("select user_id from public.marketing_agents where id = $1", [agent.id])
      return rows[0].user_id
    })
    expect(firstLogin).not.toBeNull()

    const newAddress = email("second-address")
    const edited = await setAgentEmail(client, agent.id, newAddress)

    expect(edited).toEqual({ ok: true, data: { email: newAddress, previousEmail: expect.any(String) } })
    const after = await inRolledBackTransaction(async (sql) => {
      const login = await sql.query("select 1 from auth.users where id = $1", [firstLogin])
      const agentRow = await sql.query<{ email: string; user_id: string | null }>(
        "select email, user_id from public.marketing_agents where id = $1",
        [agent.id],
      )
      return { loginGone: login.rowCount === 0, ...agentRow.rows[0] }
    })
    expect(after).toEqual({ loginGone: true, email: newAddress, user_id: null })

    expect((await sendAgentInvite(client, realSender, agent.id, REDIRECT)).ok).toBe(true)
    expect(await stateOf(client, agent.id)).toBe("invited")
  })
})

// A joined agent's email is their sign-in credential. It lives in Supabase
// Auth only, and only the agent changes it there (owner decision 41).
describe("a joined agent's email", () => {
  async function record(agentId: string) {
    return inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ code: string; full_name: string; phone: string; status: string; user_id: string }>(
        "select code, full_name, phone, status, user_id from public.marketing_agents where id = $1",
        [agentId],
      )
      return rows[0]
    })
  }

  test("the Manager can't edit it, through the app or the database, and nothing changes", async () => {
    const agent = await joinedAgent("joined-edit")

    expect(await setAgentEmail(await manager(), agent.id, email("joined-edit-after"))).toEqual({
      ok: false,
      error: { kind: "already-joined" },
    })
    const direct = await (await manager()).rpc("set_marketing_agent_email", { agent_id: agent.id, email: email("joined-direct") })
    expect(direct.error?.message).toBe("already_joined")

    expect(await storedEmail(agent.id)).toBe(agent.address)
    expect(await loginEmail(agent.userId)).toBe(agent.address)
    expect(await stateOf(await manager(), agent.id)).toBe("joined")
  })

  test("the agent can't change their Discount code, name or email on the record, through the database or their login's details", async () => {
    const agent = await joinedAgent("self-identity")
    const before = await record(agent.id)
    const session = await signedIn({ email: agent.address, password: "fixture-password" })

    await expect(
      asUser(agent.userId, (sql) =>
        sql.query("update public.marketing_agents set code = 'HACK-1', full_name = 'Someone Else' where id = $1", [agent.id]),
      ),
    ).rejects.toThrow(/permission denied/)
    const viaApi = await session.from("marketing_agents").update({ code: "HACK-1" }).eq("id", agent.id).select()
    expect(viaApi.data ?? []).toEqual([])
    const viaRpc = await session.rpc("set_marketing_agent_email", { agent_id: agent.id, email: email("self-rpc") })
    expect(viaRpc.error?.message).toBe("not_permitted")

    // Details on the login are never read as the record.
    expect((await session.auth.updateUser({ data: { code: "HACK-1", full_name: "Someone Else" } })).error).toBeNull()

    expect(await record(agent.id)).toEqual(before)
    expect(await storedEmail(agent.id)).toBe(agent.address)
  })
})

describe("the signed-in agent", () => {
  test("switched off or access off gives the state and nothing else", async () => {
    const offState = await inRolledBackTransaction(async (sql) => {
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("select public.set_agent_access(false)")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: SEEDED_AGENT.userId, role: "authenticated" })])
      return (await sql.query("select * from public.current_agent_account()")).rows
    })
    expect(offState).toEqual([{ state: "access_off", full_name: null, code: null }])

    const switched = await inRolledBackTransaction(async (sql) => {
      await sql.query("select set_config('app.agent_status_change', $1, true)", [SEEDED_AGENT.id])
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("update public.marketing_agents set switched_off_at = now() where id = $1", [SEEDED_AGENT.id])
      await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: SEEDED_AGENT.userId, role: "authenticated" })])
      return (await sql.query("select * from public.current_agent_account()")).rows
    })
    expect(switched).toEqual([{ state: "switched_off", full_name: null, code: null }])
  })
})
