import { randomInt, randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  checkClaimNames,
  checkConfirmationNumber,
  createPhoneLogin,
  sendConfirmationNumber,
  sendSelfConfirmInvite,
  startSelfConfirm,
} from "@/lib/services/agent-self-confirm"
import { confirmationOf } from "@/lib/agent-import"
import { toCsv } from "@/lib/import"
import { checkAgentImportFile, confirmAgentImport } from "@/lib/services/agent-import"
import { createAgent } from "@/lib/services/marketing-agents"
import type { SmsSender } from "@/lib/services/sms"

import { anonClient, asSystem, secretClient, signedIn, TEST_CAPTCHA_TOKEN } from "../../support/db"
import { MANAGER } from "../../support/fixtures"

// Agent self-confirm by mobile (#503 slice 3) against local Supabase. Serial:
// these tests switch self-confirm on for the whole database, and back off.

const ENV = { OTP_HMAC_SECRET: "test-only-hmac-secret-for-self-confirm-0123456789" }

async function setSelfConfirm(enabled: boolean) {
  await asSystem((sql) => sql.query("select public.set_agent_self_confirm($1)", [enabled]))
}

beforeAll(() => setSelfConfirm(true))
// Back on, as go-live left it (20270128120100), for the files after this one.
afterAll(() => setSelfConfirm(true))

function mobile() {
  return `07${String(randomInt(10_000_000, 100_000_000))}`
}

// An Approved agent on record with three names, as the Manager adds them.
async function agentOnRecord({ phone = mobile() as string | null, names = "Neema Simu Juma" } = {}) {
  if (phone === null) return importedWithoutMobile(names)
  const created = await createAgent(await signedIn(MANAGER), { fullName: names, phone: phone ?? mobile(), whatsapp: "", email: "", code: "" })
  if (!created.ok || created.data.kind !== "created") throw new Error(`could not create: ${JSON.stringify(created)}`)
  const agent = created.data.agent
  return { id: agent.id, code: agent.code, fullName: agent.fullName, phone: phone === null ? null : agent.phone }
}

// An Approved agent imported by code and names alone, with no mobile.
async function importedWithoutMobile(names: string) {
  const letter = () => String.fromCharCode(65 + randomInt(0, 26))
  const code = `S${letter()}${letter()}-${randomInt(100, 1000)}`
  const file = `self-confirm-${randomUUID().slice(0, 8)}.csv`
  const rows = toCsv([["Code", "Full name", "Mobile", "WhatsApp", "Email"], [code, names, "", "", ""]])
  const manager = await signedIn(MANAGER)
  const checked = await checkAgentImportFile(manager, file, new TextEncoder().encode(rows))
  if (!checked.ok) throw new Error(`import check failed: ${JSON.stringify(checked.error)}`)
  const done = await confirmAgentImport(manager, confirmationOf(checked.data))
  if (!done.ok || done.data.kind !== "imported") throw new Error(`import failed: ${JSON.stringify(done)}`)
  const row = await asSystem(async (sql) => (await sql.query<{ id: string; code: string; full_name: string }>("select id, code, full_name from public.marketing_agents where import_batch_id = $1", [done.data.kind === "imported" ? done.data.batchId : ""])).rows[0])
  return { id: row.id, code: row.code, fullName: row.full_name, phone: null }
}

// A sender that keeps the messages, so the test can read the number.
function keptSender() {
  const messages: string[] = []
  const send: SmsSender = async (_to, message) => {
    messages.push(message)
    return { ok: true, data: { requestId: `kept-${messages.length}` } }
  }
  return { send, lastDigits: () => /(\d{6})/.exec(messages.at(-1) ?? "")?.[1] ?? "" }
}

const words = (digits: string) => `Al-Rahmah Complex: namba yako ya kuthibitisha ni ${digits}.`

async function start(agent: { code: string; fullName: string }, browser: string, phone: string | null = null) {
  const started = await startSelfConfirm(secretClient(), { code: agent.code, names: agent.fullName, phone, browser, ip: null })
  if (!started.ok) throw new Error("start failed")
  return started.data
}

describe("self-confirm by mobile", () => {
  test("only the database keeps the number's HMAC, never the number", async () => {
    const agent = await agentOnRecord()
    const browser = randomUUID()
    const started = await start(agent, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    const sms = keptSender()
    await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
    const stored = await asSystem(async (sql) => (await sql.query<{ digest: string }>("select digest from public.agent_confirm_numbers where attempt_id = $1", [started.attempt])).rows)
    expect(stored).toHaveLength(1)
    expect(stored[0].digest).toMatch(/^[0-9a-f]{64}$/)
    expect(stored[0].digest).not.toContain(sms.lastDigits())
  })

  test("five wrong numbers lock the number", async () => {
    const agent = await agentOnRecord()
    const browser = randomUUID()
    const started = await start(agent, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    const sms = keptSender()
    await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
    const wrong = sms.lastDigits() === "000000" ? "111111" : "000000"
    const answers = []
    for (let i = 0; i < 5; i += 1) answers.push(await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: wrong }, ENV))
    expect(answers.at(-1)).toEqual({ ok: true, data: { kind: "locked" } })
    expect(await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: sms.lastDigits() }, ENV)).toEqual({
      ok: true,
      data: { kind: "locked" },
    })
  })

  test("names that don't match say so, and five wrong tries lock the code for an hour", async () => {
    const agent = await agentOnRecord()
    for (let i = 0; i < 5; i += 1) {
      expect((await startSelfConfirm(secretClient(), { code: agent.code, names: "Zawadi Mwanaisha Kombo", phone: null, browser: randomUUID(), ip: null })).ok).toBe(true)
    }
    expect(await start(agent, randomUUID())).toEqual({ kind: "locked" })
  })

  // Fable, #546: the claim from the choice's email path skips the start.
  test("a claim on a record whose names are the proof counts its misses and lock; other records pass", async () => {
    const agent = await agentOnRecord({ phone: null })
    const claim = (names: string) => checkClaimNames(secretClient(), { code: agent.code, names })
    expect(await claim(agent.fullName)).toEqual({ ok: true, data: "ok" })
    for (let i = 0; i < 5; i += 1) expect(await claim("Zawadi Mwanaisha Kombo")).toEqual({ ok: true, data: "name_mismatch" })
    expect(await claim(agent.fullName)).toEqual({ ok: true, data: "locked" })
    // The lock is self-confirm's own: its start is locked too.
    expect(await start(agent, randomUUID())).toEqual({ kind: "locked" })

    const withMobile = await agentOnRecord()
    expect(await checkClaimNames(secretClient(), { code: withMobile.code, names: "Zawadi Mwanaisha Kombo" })).toEqual({ ok: true, data: "ok" })

    // More than six names: only the claim's exact rule can accept them (Greptile, #546).
    const long = await agentOnRecord({ phone: null, names: "Neema Simu Juma Ali Hassan Omari Bakari" })
    expect(await checkClaimNames(secretClient(), { code: long.code, names: long.fullName })).toEqual({ ok: true, data: "ok" })
  })
})

describe("phone-only logins", () => {
  test("a phone-only login without a matching proven attempt is refused", async () => {
    const agent = await agentOnRecord()
    const browser = randomUUID()
    const started = await start(agent, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    // An attempt that was started but never proven, then one that names nothing.
    for (const attempt of [started.attempt, randomUUID()]) {
      const made = await secretClient().auth.admin.createUser({
        phone: agent.phone!.slice(1),
        password: "self-confirm-password",
        phone_confirm: true,
        user_metadata: { self_confirm_attempt: attempt },
      })
      expect(made.error).not.toBeNull()
    }
    const plain = await secretClient().auth.admin.createUser({ phone: agent.phone!.slice(1), password: "self-confirm-password", phone_confirm: true })
    expect(plain.error).not.toBeNull()
    const linked = await asSystem(async (sql) => (await sql.query("select user_id from public.marketing_agents where id = $1", [agent.id])).rows[0])
    expect(linked).toEqual({ user_id: null })
  })

  test("a proven attempt's login can't be made for another mobile", async () => {
    const agent = await agentOnRecord()
    const browser = randomUUID()
    const started = await start(agent, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    const sms = keptSender()
    await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
    await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: sms.lastDigits() }, ENV)
    const other = `+2557${String(randomInt(10_000_000, 100_000_000))}`
    expect(await createPhoneLogin(secretClient(), { attempt: started.attempt, browser, phone: other, password: "self-confirm-password" }, 6)).toEqual({ ok: false, error: "not-proven" })
  })
})

describe("from the first reviews (#530)", () => {
  async function proven(agent: Awaited<ReturnType<typeof agentOnRecord>>, browser: string, typed: string | null = null) {
    const started = await start(agent, browser, typed)
    if (started.kind !== "ready") throw new Error(`not ready: ${started.kind}`)
    const sms = keptSender()
    await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
    await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: sms.lastDigits() }, ENV)
    return started.attempt
  }

  test("only the browser that proved the attempt can finish it", async () => {
    const agent = await agentOnRecord()
    const browser = randomUUID()
    const attempt = await proven(agent, browser)
    expect(await createPhoneLogin(secretClient(), { attempt, browser: randomUUID(), phone: agent.phone!, password: "self-confirm-password" }, 6)).toEqual({
      ok: false,
      error: "not-proven",
    })
    expect((await createPhoneLogin(secretClient(), { attempt, browser, phone: agent.phone!, password: "self-confirm-password" }, 6)).ok).toBe(true)
  })

  test("a proof for a typed mobile finishes nothing once the record has another one", async () => {
    // A record with no mobile proves the typed one; then a Manager puts
    // another mobile on the record (approving a claim does that).
    const agent = await agentOnRecord({ phone: null })
    const typed = `+2557${String(randomInt(10_000_000, 100_000_000))}`
    const browser = randomUUID()
    const attempt = await proven(agent, browser, typed)
    await asSystem(async (sql) => {
      // As decide_agent_email_claim fills an empty mobile.
      await sql.query("select set_config('app.agent_fill_mobile', $1, true)", [agent.id])
      await sql.query("update public.marketing_agents set phone = $1 where id = $2", [`+2557${String(randomInt(10_000_000, 100_000_000))}`, agent.id])
    })
    expect(await createPhoneLogin(secretClient(), { attempt, browser, phone: typed, password: "self-confirm-password" }, 6)).toEqual({
      ok: false,
      error: "not-proven",
    })
  })
})

describe("email instead", () => {
  // Today's invite, as utils/supabase/admin sends it.
  const inviteSender = async (email: string, redirectTo: string) => {
    const { error } = await secretClient().auth.admin.inviteUserByEmail(email, { redirectTo, data: { kind: "agent" } })
    return { error: error ? { message: error.message, status: error.status, code: error.code } : null }
  }
  const REDIRECT = "http://localhost:3100/discount-code/set-password"

  test("a stored email is kept and the typed one ignored", async () => {
    const stored = `stored-${randomUUID().slice(0, 8)}@example.test`
    const agent = await agentOnRecord()
    await asSystem((sql) => sql.query("update public.marketing_agents set email = $1 where id = $2", [stored, agent.id]))
    const browser = randomUUID()
    const started = await start(agent, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    expect(started.emailOnRecord).toBe(true)
    const sent = await sendSelfConfirmInvite(secretClient(), inviteSender, { attempt: started.attempt, browser, email: "someone-else@example.test", hourlyBudget: 1000 }, REDIRECT)
    expect(sent).toEqual({ ok: true, data: { kind: "sent", email: stored, stored: true } })
  })
})

describe("the login marker", () => {
  // A finished self-confirm by mobile: the agent, their attempt and login.
  async function selfConfirmed() {
    const agent = await agentOnRecord()
    const browser = randomUUID()
    const started = await start(agent, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    const sms = keptSender()
    await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
    await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: sms.lastDigits() }, ENV)
    const login = await createPhoneLogin(secretClient(), { attempt: started.attempt, browser, phone: agent.phone!, password: "self-confirm-password" }, 6)
    if (!login.ok) throw new Error("no login")
    return { agent, attempt: started.attempt, userId: login.data.userId }
  }

  test("a signed-in agent who writes another attempt into their own user_metadata links nothing and changes nothing", async () => {
    const intruder = await selfConfirmed()
    // Another agent, whose attempt is proven but not finished.
    const other = await agentOnRecord()
    const browser = randomUUID()
    const started = await start(other, browser)
    if (started.kind !== "ready") throw new Error("not ready")
    const sms = keptSender()
    await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
    await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: sms.lastDigits() }, ENV)

    const session = anonClient()
    const signed = await session.auth.signInWithPassword({ phone: intruder.agent.phone!.slice(1), password: "self-confirm-password", options: { captchaToken: TEST_CAPTCHA_TOKEN } })
    expect(signed.error).toBeNull()
    const rewrote = await session.auth.updateUser({ data: { self_confirm_attempt: started.attempt } })
    expect(rewrote.error).toBeNull()

    const after = await asSystem(async (sql) => {
      const row = await sql.query<{ other_user: string | null; intruder_user: string | null; other_state: string }>(
        `select (select user_id from public.marketing_agents where id = $1) as other_user,
                (select user_id from public.marketing_agents where id = $2) as intruder_user,
                (select state from public.agent_confirm_attempts where id = $3) as other_state`,
        [other.id, intruder.agent.id, started.attempt],
      )
      return row.rows[0]
    })
    expect(after).toEqual({ other_user: null, intruder_user: intruder.userId, other_state: "proven" })
  })
})
