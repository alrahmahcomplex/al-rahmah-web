import { randomInt, randomUUID } from "node:crypto"

import { Client } from "pg"
import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { changeAgentStatus, createAgent } from "@/lib/services/marketing-agents"

import { asSystem, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { MANAGER, SEEDED_AGENT } from "../support/fixtures"

// Agent identity (#188) against local Supabase: one email per login, which
// new auth users are accepted, and what an agent session gets from the base
// checks. Every agent here is the test's own, with invented names, numbers
// and example.test emails.

function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000)).padStart(8, "0")}`
}

function email(label: string) {
  return `${label}-${randomUUID().slice(0, 8)}@example.test`
}

// An Approved agent the Manager creates, with `address` as their confirmed email.
async function approvedAgent(address: string | null): Promise<{ id: string; code: string }> {
  const created = await createAgent(await signedIn(MANAGER), {
    fullName: `Rehema Identity ${randomUUID().slice(0, 8)}`,
    phone: phone(),
    whatsapp: "",
    email: address ?? "",
    code: "",
  })
  if (!created.ok || created.data.kind !== "created") throw new Error(`could not create: ${JSON.stringify(created)}`)
  return { id: created.data.agent.id, code: created.data.agent.code }
}

async function createLogin(address: string, metadata: Record<string, unknown> = {}) {
  return secretClient().auth.admin.createUser({
    email: address,
    password: "fixture-password",
    email_confirm: true,
    user_metadata: metadata,
  })
}

async function agentUserId(agentId: string): Promise<string | null> {
  return inRolledBackTransaction(async (sql) => {
    const { rows } = await sql.query<{ user_id: string | null }>("select user_id from public.marketing_agents where id = $1", [agentId])
    return rows[0].user_id
  })
}

describe("one email per login", () => {
  test("two saves of one email at once: the second waits for the first, then is refused", async () => {
    const address = email("race")
    const first = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    const second = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await Promise.all([first.connect(), second.connect()])
    try {
      await first.query("begin")
      await first.query("select public.set_audit_actor('system')")
      await first.query(
        "insert into public.marketing_agents (full_name, phone, code, status, approved_at, approved_by, email) values ('Race One', $1, $2, 'Approved', now(), $3, $4)",
        [`+2557000${randomInt(10_000, 99_999)}`, `RCO-${randomInt(100, 999)}`, MANAGER.id, address],
      )

      await second.query("begin")
      await second.query("select public.set_audit_actor('system')")
      const role = await second.query<{ id: string }>("select id from public.roles where name = 'Admissions Staff'")
      const waiting = second
        .query("insert into public.staff_members (full_name, email, role_id) values ('Race Two', $1, $2)", [address, role.rows[0].id])
        .then(
          () => "saved",
          (error: Error) => error.message,
        )

      // Still waiting on the first save's lock.
      const early = await Promise.race([waiting, new Promise((resolve) => setTimeout(() => resolve("waiting"), 300))])
      expect(early).toBe("waiting")

      await first.query("commit")
      expect(await waiting).toBe("email_taken")
    } finally {
      await first.query("rollback").catch(() => {})
      await second.query("rollback").catch(() => {})
      await Promise.all([first.end(), second.end()])
    }
  })
})

describe("who may get a login", () => {
  test("user_metadata.kind never grants or changes access", async () => {
    // Claiming to be staff still links the agent's own record, and no staff record.
    const address = email("claims-staff")
    const agent = await approvedAgent(address)
    const { data } = await createLogin(address, { kind: "staff" })
    expect(await agentUserId(agent.id)).toBe(data.user?.id)
    const staffRows = await inRolledBackTransaction((sql) =>
      sql.query("select 1 from public.staff_members where user_id = $1", [data.user?.id]),
    )
    expect(staffRows.rowCount).toBe(0)

    // Claiming to be an agent with an email nobody holds gets nothing.
    const stranger = await createLogin(email("claims-agent"), { kind: "agent" })
    expect(stranger.error).not.toBeNull()
    expect(stranger.data.user).toBeNull()
  })

  test("a Pending, switched-off or retired agent gets no login", async () => {
    const pendingAddress = email("pending")
    await asSystem((sql) =>
      sql.query("insert into public.marketing_agents (full_name, phone, code, email) values ('Pending Login', $1, $2, $3)", [
        `+2557000${randomInt(10_000, 99_999)}`,
        `PNL-${randomInt(100, 999)}`,
        pendingAddress,
      ]),
    )
    expect((await createLogin(pendingAddress)).error).not.toBeNull()

    const offAddress = email("switched-off")
    const off = await approvedAgent(offAddress)
    expect((await changeAgentStatus(await signedIn(MANAGER), off.id, "switch-off", "Left the school")).ok).toBe(true)
    expect((await createLogin(offAddress)).error).not.toBeNull()
    expect(await agentUserId(off.id)).toBeNull()

    const retiredAddress = email("retired")
    const retired = await approvedAgent(retiredAddress)
    expect((await changeAgentStatus(await signedIn(MANAGER), retired.id, "retire", "Created wrongly")).ok).toBe(true)
    expect((await createLogin(retiredAddress)).error).not.toBeNull()
  })

  test("a switched-off agent fails the sign-up check itself, not only the link step after it", async () => {
    // The link step rechecks switched-off on its own, so a refused login
    // alone can't show which step said no. Ask the sign-up check directly.
    const onAddress = email("check-on")
    await approvedAgent(onAddress)
    const offAddress = email("check-off")
    const off = await approvedAgent(offAddress)
    expect((await changeAgentStatus(await signedIn(MANAGER), off.id, "switch-off", "Left the school")).ok).toBe(true)

    const open = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ switched_on: boolean; switched_off: boolean }>(
        "select public.agent_login_open($1) as switched_on, public.agent_login_open($2) as switched_off",
        [onAddress, offAddress],
      )
      return rows[0]
    })
    expect(open).toEqual({ switched_on: true, switched_off: false })
  })
})

describe("an agent session and the base checks", () => {
  test("an agent session has no audit actor, so it can't write audited rows", async () => {
    await inRolledBackTransaction(async (sql) => {
      // Even with an actor set for the transaction, as a secret-key path would.
      await sql.query("select public.set_audit_actor('system')")
      await sql.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: SEEDED_AGENT.userId, role: "authenticated" }),
      ])
      const { rows } = await sql.query("select kind, staff_id from public.audit_actor()")
      expect(rows).toEqual([{ kind: null, staff_id: null }])
      await expect(sql.query("update public.marketing_agents set full_name = full_name || ' x' where id = $1", [SEEDED_AGENT.id])).rejects.toThrow(
        "no_audit_actor",
      )
    })
  })
})

describe("retiring an agent with a login", () => {
  test("bans the login and frees its email in Auth", async () => {
    const address = email("retire-login")
    const agent = await approvedAgent(address)
    const login = await createLogin(address)
    expect(login.error).toBeNull()
    expect((await signedIn({ email: address, password: "fixture-password" })) !== null).toBe(true)

    expect((await changeAgentStatus(await signedIn(MANAGER), agent.id, "retire", "Created wrongly")).ok).toBe(true)

    const user = await inRolledBackTransaction(async (sql) => {
      const { rows } = await sql.query<{ email: string | null; banned: boolean; sessions: number }>(
        `select u.email, u.banned_until > now() as banned,
           (select count(*)::int from auth.sessions s where s.user_id = u.id) as sessions
         from auth.users u where u.id = $1`,
        [login.data.user?.id],
      )
      return rows[0]
    })
    expect(user).toEqual({ email: `${login.data.user?.id}@retired.invalid`, banned: true, sessions: 0 })
    await expect(signedIn({ email: address, password: "fixture-password" })).rejects.toThrow()

    // The email is free for a correct record and a new login.
    await approvedAgent(address)
    expect((await createLogin(address)).error).toBeNull()
  })
})
