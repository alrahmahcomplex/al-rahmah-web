import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadInterviews, registerForInterview, setInterviewFeeStatus } from "@/lib/services/interviews"
import { createLead } from "@/lib/services/leads"
import {
  changeAgentStatus,
  checkNewAgent,
  createAgent,
  getRecreatePreview,
  recreateAgent,
} from "@/lib/services/marketing-agents"
import { setLeadReferralCode } from "@/lib/services/referral"

import { registerApprovedAgent } from "../support/agents"
import { anonClient, asSystem, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER, SUPER_ADMIN } from "../support/fixtures"

// Creating an agent and recreating a retired one (#189), through the
// Manager's actions, against local Supabase. Every agent and lead is the
// test's own, with invented names, numbers and codes.

const DAY = 24 * 60 * 60 * 1000
const yesterday = tanzaniaToday(new Date(Date.now() - DAY))
const thisYear = Number(tanzaniaToday().slice(0, 4))

function phone() {
  return `07${String(randomInt(10_000_000, 100_000_000)).padStart(8, "0")}`
}
const asE164 = (local: string) => `+255${local.slice(1)}`

function name(stem = "Neema Create") {
  return `${stem} ${randomUUID().slice(0, 8)}`
}

type Agent = { id: string; code: string; fullName: string; phone: string }

async function approvedAgent(): Promise<Agent> {
  const fullName = name("Baraka Recreate")
  const number = phone()
  const { id, code } = await registerApprovedAgent(MANAGER, { fullName, phone: number })
  return { id, code, fullName, phone: asE164(number) }
}

async function codedLead(code: string, { register = false } = {}) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Create Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 5", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const set = await setLeadReferralCode(await signedIn(ADMISSIONS), created.data.leadId, code)
  if (!set.ok) throw new Error(`could not set the code: ${set.error}`)
  if (!register) return { leadId: created.data.leadId, interviewId: null }
  const registered = await registerForInterview(await signedIn(ADMISSIONS), created.data.leadId)
  if (!registered.ok) throw new Error(`registration failed: ${registered.error}`)
  return { leadId: created.data.leadId, interviewId: registered.data.interviewId }
}

async function interviewFee(leadId: string) {
  const interviews = await getLeadInterviews(await signedIn(ADMISSIONS), leadId)
  if (!interviews.ok) throw new Error(`could not read the interviews: ${interviews.error}`)
  return { amount: interviews.data[0].amount, feeStatus: interviews.data[0].feeStatus }
}

async function agentRow(id: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (
        await sql.query(
          "select id, full_name, phone, whatsapp, email, code, status::text, approved_by, retired_at, switched_off_at, user_id from public.marketing_agents where id = $1",
          [id],
        )
      ).rows[0],
  )
}

async function agentsWithPhone(e164: string) {
  return inRolledBackTransaction(
    async (sql) => (await sql.query("select id from public.marketing_agents where phone = $1", [e164])).rows.map((r) => r.id as string),
  )
}

async function retire(agentId: string) {
  const done = await changeAgentStatus(await signedIn(MANAGER), agentId, "retire", "Test: wrong record")
  if (!done.ok) throw new Error(`could not retire: ${done.error}`)
}

describe("Seam 1: the Manager creates an agent", () => {
  test("Admissions Staff, the Accountant and a signed-out visitor are refused, and nothing is created", async () => {
    const number = phone()
    for (const client of [await signedIn(ADMISSIONS), await signedIn(ACCOUNTANT), anonClient()]) {
      expect(await createAgent(client, { fullName: name(), phone: number })).toEqual({ ok: false, error: { kind: "forbidden" } })
      expect(await checkNewAgent(client, { fullName: name(), phone: number })).toEqual({ ok: false, error: { kind: "forbidden" } })
    }
    expect(await agentsWithPhone(asE164(number))).toEqual([])
  })
})

describe("Seam 1: Recreate", () => {
  test("moves a linked login to the new record", async () => {
    const old = await approvedAgent()
    const userId = await linkLogin(old.id)
    const done = await recreateAgent(await signedIn(MANAGER), old.id, { fullName: old.fullName, phone: old.phone }, "Wrong WhatsApp")
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(await agentRow(old.id)).toMatchObject({ user_id: null })
    expect(await agentRow(done.data.agent.id)).toMatchObject({ user_id: userId })
  })

  test("recreates a retired record whose code no one holds: the students return to the code and their unpaid fees get the discount back", async () => {
    const old = await approvedAgent()
    const unpaid = await codedLead(old.code, { register: true })
    const paid = await codedLead(old.code, { register: true })
    expect((await setInterviewFeeStatus(await signedIn(ACCOUNTANT), paid.interviewId!, "paid")).ok).toBe(true)
    await retire(old.id)
    expect(await interviewFee(unpaid.leadId)).toEqual({ amount: 50000, feeStatus: "Not Paid" })

    const preview = await getRecreatePreview(await signedIn(MANAGER), old.id)
    expect(preview).toMatchObject({
      ok: true,
      data: { agent: { id: old.id, retired: true }, studentCount: 2, families: [{ leadId: unpaid.leadId, feeNow: 50000, feeAfter: 40000 }] },
    })

    const number = phone()
    const done = await recreateAgent(await signedIn(MANAGER), old.id, { fullName: old.fullName, phone: number }, "Same person, new number")
    expect(done).toEqual({
      ok: true,
      data: { agent: { id: expect.any(String), fullName: old.fullName, code: old.code }, studentCount: 2, feeChangeCount: 1 },
    })
    expect(await interviewFee(unpaid.leadId)).toEqual({ amount: 40000, feeStatus: "Not Paid" })
    expect(await interviewFee(paid.leadId)).toEqual({ amount: 40000, feeStatus: "Paid" })

    // Once the code is held again, the retired record can't be recreated twice.
    expect(await recreateAgent(await signedIn(MANAGER), old.id, { fullName: old.fullName, phone: phone() }, "Again")).toEqual({
      ok: false,
      error: { kind: "retired" },
    })
  })
})

// Gives an agent record a login, as agent sign-in does (#188): a confirmed
// email on the record, then the auth user, which the sign-up trigger links.
async function linkLogin(agentId: string): Promise<string> {
  const email = `login-${randomUUID().slice(0, 8)}@example.test`
  await asSystem((sql) => sql.query("update public.marketing_agents set email = $1 where id = $2", [email, agentId]))
  const { data, error } = await secretClient().auth.admin.createUser({ email, password: "fixture-password", email_confirm: true })
  if (error || !data.user) throw new Error(`could not create the login: ${error?.message}`)
  return data.user.id
}

// A direct connection acting as `person`'s signed-in session, as the API
// would, for holding a transaction open while another one runs.
async function sessionOf(person: { id: string }) {
  const { Client } = await import("pg")
  const sql = new Client({ connectionString: process.env.SUPABASE_DB_URL })
  await sql.connect()
  // A deadlock or a lost wake-up fails the test instead of hanging it.
  await sql.query("set statement_timeout = '15s'")
  await sql.query("begin")
  const { rows } = await sql.query<{ user_id: string }>("select user_id from public.staff_members where id = $1", [person.id])
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: rows[0].user_id, role: "authenticated" })])
  return sql
}

async function stillWaiting(promise: Promise<unknown>): Promise<boolean> {
  const waiting = Symbol("waiting")
  const first = await Promise.race([promise.then(() => null, () => null), new Promise((resolve) => setTimeout(() => resolve(waiting), 500))])
  return first === waiting
}

async function lockedAmount(interviewId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query<{ locked_amount: number | null }>("select locked_amount from public.interviews where id = $1", [interviewId])).rows[0]
        .locked_amount,
  )
}

async function recreatedCount(agentId: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query("select fee_change_count from public.agent_status_changes where agent_id = $1 and kind = 'recreated'", [agentId])).rows.map(
        (r) => r.fee_change_count as number,
      ),
  )
}

describe("a payment and the Recreate of a retired code at once", () => {
  test("a fee marked Paid during the Recreate waits for it, and is locked at the discounted fee the count promised", async () => {
    const old = await approvedAgent()
    const lead = await codedLead(old.code, { register: true })
    await retire(old.id)
    const manager = await sessionOf(MANAGER)
    const accountant = await sessionOf(ACCOUNTANT)
    try {
      const done = await manager.query("select public.recreate_marketing_agent($1, $2, $3, null, null, 'Same person') as r", [
        old.id,
        old.fullName,
        phone(),
      ])
      expect(done.rows[0].r.fee_change_count).toBe(1)
      const paying = accountant.query("select public.set_interview_fee_status($1, 'Paid')", [lead.interviewId])
      expect(await stillWaiting(paying)).toBe(true)
      await manager.query("commit")
      await paying
      await accountant.query("commit")
    } finally {
      await Promise.all([manager.end(), accountant.end()])
    }
    expect(await lockedAmount(lead.interviewId!)).toBe(40000)
    expect(await recreatedCount(old.id)).toEqual([1])
  })

  test("a Recreate during a payment waits for it, and doesn't count the fee just Paid", async () => {
    const old = await approvedAgent()
    const lead = await codedLead(old.code, { register: true })
    await retire(old.id)
    const accountant = await sessionOf(ACCOUNTANT)
    const manager = await sessionOf(MANAGER)
    try {
      await accountant.query("select public.set_interview_fee_status($1, 'Paid')", [lead.interviewId])
      const recreating = manager.query("select public.recreate_marketing_agent($1, $2, $3, null, null, 'Same person') as r", [
        old.id,
        old.fullName,
        phone(),
      ])
      expect(await stillWaiting(recreating)).toBe(true)
      await accountant.query("commit")
      expect((await recreating).rows[0].r.fee_change_count).toBe(0)
      await manager.query("commit")
    } finally {
      await Promise.all([manager.end(), accountant.end()])
    }
    expect(await lockedAmount(lead.interviewId!)).toBe(50000)
    expect(await recreatedCount(old.id)).toEqual([0])
  })
})

describe("an email belongs to one login: staff or agent", () => {
  async function inviteRoleId() {
    return inRolledBackTransaction(
      async (sql) => (await sql.query<{ id: string }>("select id from public.roles where name = 'Admissions Staff'")).rows[0].id,
    )
  }

  test("an agent create and a staff invite of one email at once: the second waits and is refused", async () => {
    const roleId = await inviteRoleId()
    const inviter = SUPER_ADMIN
    for (const first of ["agent", "staff"] as const) {
      const email = `race-${randomUUID().slice(0, 8)}@example.test`
      const manager = await sessionOf(MANAGER)
      const administrator = await sessionOf(inviter)
      const createAgentSql = () =>
        manager.query("select public.create_marketing_agent($1, $2, null, $3, null) as r", [name(), phone(), email])
      const inviteSql = () => administrator.query("select public.invite_staff_member('Race Staff', $1, $2)", [email, roleId])
      try {
        if (first === "agent") {
          expect((await createAgentSql()).rows[0].r.outcome).toBe("created")
          const inviting = inviteSql()
          expect(await stillWaiting(inviting)).toBe(true)
          await manager.query("commit")
          await expect(inviting).rejects.toThrow("email_in_use")
        } else {
          await inviteSql()
          const creating = createAgentSql()
          expect(await stillWaiting(creating)).toBe(true)
          await administrator.query("commit")
          await expect(creating).rejects.toThrow("email_taken")
        }
      } finally {
        await Promise.all([manager.end(), administrator.end()])
      }
    }
  })
})
