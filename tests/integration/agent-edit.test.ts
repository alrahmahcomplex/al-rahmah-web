import { randomInt, randomUUID } from "node:crypto"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { agentCodePrefix, followingCode } from "@/lib/agent-registration"
import { tanzaniaToday } from "@/lib/school-calendar"
import { editAgent, type AgentEditDraft } from "@/lib/services/agent-edit"
import { createLead } from "@/lib/services/leads"
import { createAgent } from "@/lib/services/marketing-agents"
import { setLeadReferralCode } from "@/lib/services/referral"

import { anonClient, asSystem, inRolledBackTransaction, secretClient, signedIn } from "../support/db"
import { ACCOUNTANT, ADMISSIONS, MANAGER } from "../support/fixtures"

// Edit agent (#668, spec #666 decisions 1–8) against local Supabase: one
// function corrects the name, mobile, WhatsApp, email and code in place.
// Every agent, lead and Promo code is the test's own, with invented names,
// numbers and codes. The login's mobile move, which needs the one test
// number local Auth takes a code for, is in serial/agent-edit-login-phone.

const thisYear = Number(tanzaniaToday().slice(0, 4))
const yesterday = tanzaniaToday(new Date(Date.now() - 24 * 60 * 60 * 1000))

const letter = () => String.fromCharCode(65 + randomInt(0, 26))
const digits = () => String(randomInt(100, 1000))

function mobile() {
  return `07${String(randomInt(10_000_000, 100_000_000))}`
}
const asE164 = (local: string) => `+255${local.slice(1)}`

// Three words whose first letters are random, so a code made from them is
// unlikely to have been held by any record before.
function personName() {
  return `${letter()}ALUM ${letter()}AMISI ${letter()}MARY ${randomUUID().slice(0, 6).toUpperCase()}`
}

type Agent = { id: string; fullName: string; phone: string; code: string; email: string | null }

async function agent({ email = false }: { email?: boolean } = {}): Promise<Agent> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const fullName = personName()
    const phone = mobile()
    const address = email ? `edit-${randomUUID().slice(0, 8)}@example.test` : ""
    const made = await createAgent(await signedIn(MANAGER), {
      fullName,
      phone,
      whatsapp: "",
      email: address,
      code: `${agentCodePrefix(fullName)}-${digits()}`,
    })
    if (made.ok && made.data.kind === "created") {
      return { id: made.data.agent.id, fullName: made.data.agent.fullName, phone: asE164(phone), code: made.data.agent.code, email: address || null }
    }
  }
  throw new Error("could not make an agent")
}

// The sheet's boxes as the agent has them now, with `change` on top.
function boxes(of: Agent, change: Partial<AgentEditDraft> = {}): AgentEditDraft {
  return { fullName: of.fullName, phone: of.phone, whatsapp: "", email: of.email ?? "", code: of.code, ...change }
}

async function edit(of: Agent, change: Partial<AgentEditDraft>, staff = MANAGER) {
  return editAgent(await signedIn(staff), of.id, boxes(of, change))
}

async function row(id: string) {
  return inRolledBackTransaction(
    async (sql) =>
      (await sql.query("select full_name, phone, whatsapp, email, code, user_id from public.marketing_agents where id = $1", [id])).rows[0],
  )
}

async function codedLead(code: string) {
  const created = await createLead(await signedIn(ADMISSIONS), {
    guardian: {
      contact: { fullName: "Edit Parent", relationship: "Father", phone: `06${String(randomInt(0, 100_000_000)).padStart(8, "0")}` },
    },
    student: { fullName: `Pupil ${randomUUID().slice(0, 8)}`, className: "STD 5", enrollmentYear: thisYear + 1, dayOrBoarding: "Day" },
    start: { kind: "walk-in", visitDate: yesterday },
  })
  if (!created.ok) throw new Error(`setup failed: ${JSON.stringify(created.error)}`)
  const set = await setLeadReferralCode(await signedIn(ADMISSIONS), created.data.leadId, code)
  if (!set.ok) throw new Error(`could not set the code: ${set.error}`)
  return created.data.leadId
}

describe("who may edit", () => {
  test("only staff with agents.approve: Admissions Staff, the Accountant and a signed-out visitor are refused, and nothing changes", async () => {
    const one = await agent()
    expect(await edit(one, { fullName: "CHANGED BY ADMISSIONS" }, ADMISSIONS)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await edit(one, { fullName: "CHANGED BY ACCOUNTANT" }, ACCOUNTANT)).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect(await editAgent(anonClient(), one.id, boxes(one, { fullName: "CHANGED BY NOBODY" }))).toEqual({ ok: false, error: { kind: "forbidden" } })
    expect((await row(one.id)).full_name).toBe(one.fullName)
  })
})

describe("the code", () => {
  test("follows a corrected name: new initials, the same number; the old code is never given again", async () => {
    const one = await agent()
    const words = one.fullName.split(" ")
    const swapped = words[1].startsWith("K") ? "Q" : "K"
    const corrected = [words[0], `${swapped}${words[1].slice(1)}`, ...words.slice(2)].join(" ")
    const next = followingCode(one.code, corrected)
    expect(next.slice(4)).toBe(one.code.slice(4))
    expect(next).not.toBe(one.code)

    const saved = await edit(one, { fullName: corrected, code: next })
    expect(saved.ok && saved.data).toMatchObject({ changed: ["full_name", "code"], previousCode: one.code, agent: { code: next } })

    const state = await asSystem(async (sql) => {
      const found = await sql.query<{ holder: string | null; old_holder: string | null; retired: boolean }>(
        `select (select a.id::text from public.agent_for_code($1) a) as holder,
                (select a.id::text from public.agent_for_code($2) a) as old_holder,
                public.discount_code_retired($2) as retired`,
        [next, one.code],
      )
      return found.rows[0]
    })
    expect(state).toEqual({ holder: one.id, old_holder: null, retired: true })

    // Going back to the old code, or giving it to another agent, is refused.
    const back = await editAgent(await signedIn(MANAGER), one.id, { ...boxes(one), fullName: corrected, code: one.code })
    expect(back).toEqual({ ok: false, error: { kind: "retired-code" } })
    const other = await agent()
    expect(await edit(other, { code: one.code })).toEqual({ ok: false, error: { kind: "retired-code" } })
  })

  test("stays while an applicant carries it, saying how many; the name still changes", async () => {
    const one = await agent()
    await codedLead(one.code)
    await codedLead(one.code)
    expect(await edit(one, { code: followingCode(one.code, "ZUBERI YUSUF XAVIER") })).toEqual({
      ok: false,
      error: { kind: "code-carried", students: 2 },
    })
    const saved = await edit(one, { fullName: `${one.fullName} II` })
    expect(saved.ok && saved.data.changed).toEqual(["full_name"])
    expect((await row(one.id)).code).toBe(one.code)
  })
})

describe("the email", () => {
  async function joined() {
    const one = await agent({ email: true })
    const login = await secretClient().auth.admin.createUser({ email: one.email!, password: "fixture-password", email_confirm: true })
    if (login.error || !login.data.user) throw new Error(`could not create the login: ${login.error?.message}`)
    return one
  }

  test("a joined agent's email is theirs: a new one is refused, the one on file passes, and the rest still saves", async () => {
    const one = await joined()
    expect(await edit(one, { email: `other-${randomUUID().slice(0, 8)}@example.test` })).toEqual({ ok: false, error: { kind: "email-locked" } })
    expect(await edit(one, { email: "" })).toEqual({ ok: false, error: { kind: "email-locked" } })
    const saved = await edit(one, { fullName: `${one.fullName} B` })
    expect(saved.ok && saved.data.changed).toEqual(["full_name"])
    expect((await row(one.id)).email).toBe(one.email)
  })
})

describe("the database guard", () => {
  test("still refuses a code or mobile change made any other way", async () => {
    const one = await agent()
    await expect(
      asSystem((sql) => sql.query("update public.marketing_agents set code = $1 where id = $2", [followingCode(one.code, "ZUBERI YUSUF XAVIER"), one.id])),
    ).rejects.toThrow("agent_locked")
    await expect(asSystem((sql) => sql.query("update public.marketing_agents set phone = $1 where id = $2", [asE164(mobile()), one.id]))).rejects.toThrow(
      "agent_locked",
    )
    // The setting opens the guard for the one agent it names, and no other.
    const other = await agent()
    await expect(
      asSystem(async (sql) => {
        await sql.query("select set_config('app.agent_edit', $1, true)", [other.id])
        await sql.query("update public.marketing_agents set code = $1 where id = $2", [followingCode(one.code, "ZUBERI YUSUF XAVIER"), one.id])
      }),
    ).rejects.toThrow("agent_locked")
  })
})
