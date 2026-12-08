import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { Client } from "pg"

import { tanzaniaToday } from "@/lib/school-calendar"
import { createLead } from "@/lib/services/leads"
import { approveAgent } from "@/lib/services/marketing-agents"
import { estimateDiscountCode, findReferralAgent, getLeadReferral, setLeadReferralCode } from "@/lib/services/referral"

import { registerPendingAgent } from "../support/agents"
import { asSystem, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ADMISSIONS, MANAGER } from "../support/fixtures"

// One current agent per Discount code (#184): agent_for_code, the cached
// status columns and their history, and partial uniqueness. No screen retires
// or switches off an agent yet, so these tests do it as the database owner
// through record_agent_status_change, the one internal writer. Every agent and
// lead is the test's own, with invented names and numbers.

const today = tanzaniaToday()
const thisYear = Number(today.slice(0, 4))

function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000)).padStart(8, "0")}`
}

const asE164 = (local: string) => `+255${local.slice(1)}`

type Agent = { id: string; code: string; fullName: string; phone: string }

async function newAgent({ approved = false } = {}): Promise<Agent> {
  const fullName = `Upendo Resolver ${randomUUID().slice(0, 8)}`
  const number = phone()
  const { id, code } = await registerPendingAgent({ fullName, phone: number })
  if (approved) {
    const done = await approveAgent(await signedIn(MANAGER), id)
    if (!done.ok) throw new Error(`could not approve: ${done.error}`)
  }
  return { id, code, fullName, phone: asE164(number) }
}

async function newLead(code: string | null = null): Promise<string> {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Resolver Parent", relationship: "Mother", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 4", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: today },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  if (code) {
    const set = await setLeadReferralCode(await signedIn(ADMISSIONS), created.data.leadId, code)
    if (!set.ok) throw new Error(`could not set the code: ${set.error}`)
  }
  return created.data.leadId
}

function changeStatus(sql: Client, agentId: string, kind: string, newAgentId: string | null = null) {
  return sql.query("select public.record_agent_status_change($1, $2, $3, $4)", [agentId, kind, `Test: ${kind}`, newAgentId])
}

async function fee(leadId: string) {
  const referral = await getLeadReferral(await signedIn(ADMISSIONS), leadId)
  if (!referral.ok) throw new Error(`could not read the fee: ${referral.error}`)
  return referral.data
}

// A function body that compares a marketing_agents code column, whether as
// `alias.code`, `marketing_agents.code` or a bare `code` on an unaliased
// marketing_agents query. Comments are left out first.
const NOT_ALIASES = new Set([
  "where", "on", "join", "left", "inner", "for", "using", "set", "order", "group",
  "limit", "returning", "values", "select", "union", "into",
])

function comparesAgentCode(source: string): boolean {
  const body = source.toLowerCase().replace(/--.*$/gm, "")
  const names = new Set(["marketing_agents"])
  for (const match of body.matchAll(/marketing_agents\b(?:\s+as)?\s+([a-z_][a-z0-9_]*)/g)) {
    if (!NOT_ALIASES.has(match[1])) names.add(match[1])
  }
  const comparison = "(=|<>|!=|\\bis\\s+(not\\s+)?distinct\\s+from\\b|\\bin\\s*\\(|\\blike\\b|~)"
  for (const name of names) {
    const column = `\\b${name}\\.code\\b`
    if (new RegExp(`${column}\\s*${comparison}`).test(body) || new RegExp(`${comparison}\\s*${column}`).test(body)) return true
  }
  // `from public.marketing_agents where code = …`, with no alias.
  return /marketing_agents\s+where\b[^;]*\bcode\s*(=|<>|!=|\bin\b|\bis\b)/.test(body)
}

// The functions allowed to read agents by their code column. Every other
// lookup goes through them. retired_agent_for_code (#189) finds the retired
// record Recreate starts from. agent_delete_chain (#647) finds every record
// holding the code, retired ones too, for the delete.
const CODE_READERS = ["agent_for_code", "agent_code_issued", "retired_agent_for_code", "agent_delete_chain"]

async function functionsComparingAgentCode(sql: Client): Promise<string[]> {
  const { rows } = await sql.query<{ name: string; source: string }>(
    `select p.proname as name, p.prosrc as source
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosrc ilike '%marketing_agents%'`,
  )
  return rows.filter((r) => !CODE_READERS.includes(r.name) && comparesAgentCode(r.source)).map((r) => r.name)
}

describe("one rule for code lookups", () => {
  test("no function compares an agent's code column except the code readers", async () => {
    expect(await inRolledBackTransaction(functionsComparingAgentCode)).toEqual([])
  })
})

describe("the discount rule", () => {
  test("an Approved agent who is switched off gives no discount, and switching on restores it", async () => {
    const agent = await newAgent({ approved: true })
    const lead = await newLead(agent.code)

    await asSystem((sql) => changeStatus(sql, agent.id, "switched_off"))
    expect(await fee(lead)).toMatchObject({ amount: 50000, discountApplied: false })
    expect(await estimateDiscountCode(secretClient(), agent.code)).toEqual({
      ok: true,
      data: { state: "switched_off", amount: 50000 },
    })

    await asSystem((sql) => changeStatus(sql, agent.id, "switched_on"))
    expect(await fee(lead)).toMatchObject({ amount: 40000, discountApplied: true })
    expect(await estimateDiscountCode(secretClient(), agent.code)).toEqual({ ok: true, data: { state: "approved", amount: 40000 } })
  })

  test("a retired Approved agent's code gives no discount and names no agent", async () => {
    const agent = await newAgent({ approved: true })
    const lead = await newLead(agent.code)
    await asSystem((sql) => changeStatus(sql, agent.id, "retired"))

    expect(await fee(lead)).toMatchObject({
      code: agent.code,
      state: "unrecognised",
      agentName: null,
      amount: 50000,
      discountApplied: false,
      switchedOffAt: null,
      kind: "agent",
      discountState: "retired",
      amountOff: 0,
    })
    expect(await estimateDiscountCode(secretClient(), agent.code)).toEqual({ ok: true, data: { state: "unknown", amount: 50000 } })
    expect(await findReferralAgent(await signedIn(ADMISSIONS), agent.code)).toEqual({ ok: true, data: null })
  })
})

describe("partial uniqueness", () => {
  test("two current records can't share a code or a phone; a retired one doesn't count", async () => {
    const agent = await newAgent()
    const insert = (code: string, number: string) =>
      inRolledBackTransaction(async (sql) => {
        await sql.query("select public.set_audit_actor('system')")
        await sql.query("insert into public.marketing_agents (full_name, phone, code) values ('Duplicate', $1, $2)", [number, code])
      })
    await expect(insert(agent.code, asE164(phone()))).rejects.toThrow(/duplicate key/)
    await expect(insert(`ZZZ-${randomInt(100, 1000)}`, agent.phone)).rejects.toThrow(/duplicate key/)

    await asSystem((sql) => changeStatus(sql, agent.id, "retired"))
    await expect(insert(agent.code, agent.phone)).resolves.toBeUndefined()
  })

})

describe("the cached status columns and their history", () => {
  async function state(agentId: string) {
    return inRolledBackTransaction(async (sql) => {
      const agent = await sql.query<{ retired_at: Date | null; switched_off_at: Date | null }>(
        "select retired_at, switched_off_at from public.marketing_agents where id = $1",
        [agentId],
      )
      const changes = await sql.query(
        "select kind, changed_at from public.agent_status_changes where agent_id = $1 order by changed_at, sequence",
        [agentId],
      )
      return { ...agent.rows[0], changes: changes.rows as { kind: string; changed_at: Date }[] }
    })
  }

  // What the history says the cache should hold.
  function expected(changes: { kind: string; changed_at: Date }[]) {
    let switchedOff: Date | null = null
    let retired: Date | null = null
    for (const change of changes) {
      if (change.kind === "switched_off") switchedOff = change.changed_at
      if (change.kind === "switched_on") switchedOff = null
      if (change.kind === "retired" || change.kind === "recreated") retired = change.changed_at
    }
    return { switched_off_at: switchedOff, retired_at: retired }
  }

  test("a change whose transaction began before another committed still replays after it", async () => {
    const agent = await newAgent({ approved: true })
    // Opened first, so its transaction start is earlier than the switch-off.
    const early = new Client({ connectionString: process.env.SUPABASE_DB_URL })
    await early.connect()
    try {
      await early.query("begin")
      await early.query("select public.set_audit_actor('system')")
      await new Promise((resolve) => setTimeout(resolve, 20))

      await asSystem((sql) => changeStatus(sql, agent.id, "switched_off"))

      await changeStatus(early, agent.id, "switched_on")
      await early.query("commit")
    } finally {
      await early.query("rollback").catch(() => {})
      await early.end()
    }

    const now = await state(agent.id)
    expect(now.changes.map((c) => c.kind)).toEqual(["switched_off", "switched_on"])
    expect(now.switched_off_at).toBeNull()
    expect({ retired_at: now.retired_at, switched_off_at: now.switched_off_at }).toEqual(expected(now.changes))
  })
})
