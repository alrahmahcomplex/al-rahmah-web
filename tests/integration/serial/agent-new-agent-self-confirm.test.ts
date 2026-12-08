import { randomInt, randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  checkConfirmationNumber,
  createPhoneLogin,
  pendingAgentCode,
  sendConfirmationNumber,
  setNewAgentEmail,
  startNewAgentSelfConfirm,
  startSelfConfirm,
} from "@/lib/services/agent-self-confirm"
import { createAgent } from "@/lib/services/marketing-agents"
import type { SmsSender } from "@/lib/services/sms"

import { anonClient, asSystem, secretClient, signedIn, TEST_CAPTCHA_TOKEN } from "../../support/db"
import { MANAGER } from "../../support/fixtures"

// New agents choose how to sign in too (#503 slice 4d-b) against local
// Supabase. Serial: these tests switch self-confirm on for the whole
// database, and back off.

const ENV = { OTP_HMAC_SECRET: "test-only-hmac-secret-for-self-confirm-0123456789" }
const PASSWORD = "new-agent-password"

async function setSelfConfirm(enabled: boolean) {
  await asSystem((sql) => sql.query("select public.set_agent_self_confirm($1)", [enabled]))
}

beforeAll(() => setSelfConfirm(true))
// Back on, as go-live left it (20270128120100), for the files after this one.
afterAll(() => setSelfConfirm(true))

const mobile = () => `07${String(randomInt(10_000_000, 100_000_000))}`
const e164 = (local: string) => `+255${local.slice(1)}`
const names = () => `Baraka Mpya ${String.fromCharCode(65 + randomInt(0, 26))}${randomUUID().replace(/[^a-z]/g, "").slice(0, 6)}`

function keptSender() {
  const messages: string[] = []
  const send: SmsSender = async (_to, message) => {
    messages.push(message)
    return { ok: true, data: { requestId: `kept-${messages.length}` } }
  }
  return { send, lastDigits: () => /(\d{6})/.exec(messages.at(-1) ?? "")?.[1] ?? "" }
}
const words = (digits: string) => `Al-Rahmah Complex: namba yako ya kuthibitisha ni ${digits}.`

async function startNew(fullName: string, phone: string, browser: string) {
  const started = await startNewAgentSelfConfirm(secretClient(), { fullName, phone, whatsapp: "", browser, ip: null })
  if (!started.ok) throw new Error("start failed")
  return started.data
}

async function record(code: string) {
  return asSystem(async (sql) => {
    const { rows } = await sql.query<{ id: string; status: string; email: string | null; user_id: string | null; phone: string | null; joined: boolean }>(
      "select id, status, email, user_id, phone, user_id is not null and public.agent_joined(user_id) as joined from public.marketing_agents where code = $1",
      [code],
    )
    return rows[0]
  })
}

// Proves the mobile and sets the password: the whole mobile path.
async function joinByMobile(fullName: string, phone: string) {
  const browser = randomUUID()
  const started = await startNew(fullName, phone, browser)
  if (started.kind !== "ready") throw new Error(`not ready: ${started.kind}`)
  const sms = keptSender()
  const sent = await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.attempt, browser }, words, ENV)
  expect(sent).toEqual({ ok: true, data: { kind: "sent", phone: e164(phone), onRecord: true, show: true } })
  expect(await checkConfirmationNumber(secretClient(), { attempt: started.attempt, browser, digits: sms.lastDigits() }, ENV)).toEqual({
    ok: true,
    data: { kind: "right", phone: e164(phone) },
  })
  const login = await createPhoneLogin(secretClient(), { attempt: started.attempt, browser, phone: e164(phone), password: PASSWORD }, 6)
  expect(login.ok).toBe(true)
  return started
}

async function signInByMobile(phone: string) {
  const session = anonClient()
  const signed = await session.auth.signInWithPassword({ phone: e164(phone).slice(1), password: PASSWORD, options: { captchaToken: TEST_CAPTCHA_TOKEN } })
  if (signed.error) throw new Error(signed.error.message)
  return session
}

describe("a new agent's start", () => {
  test("the same person sending again from the same browser goes on with their Pending record; any other browser or name finds the mobile has a code", async () => {
    const fullName = names()
    const phone = mobile()
    const browser = randomUUID()
    const first = await startNew(fullName, phone, browser)
    const again = await startNew(fullName, phone, browser)
    expect(again.kind === "ready" && first.kind === "ready" && again.code === first.code).toBe(true)
    // A name and a mobile alone never adopt the record from another browser (Sol, #538).
    expect(await startNew(fullName, phone, randomUUID())).toEqual({ kind: "code_needed" })
    expect(await startNew(names(), phone, browser)).toEqual({ kind: "code_needed" })

    const onRecord = await createAgent(await signedIn(MANAGER), { fullName: names(), phone: mobile(), whatsapp: "", email: "", code: "" })
    if (!onRecord.ok || onRecord.data.kind !== "created") throw new Error("could not create")
    const local = `0${onRecord.data.agent.phone.slice(4)}`
    expect(await startNew(onRecord.data.agent.fullName, local, randomUUID())).toEqual({ kind: "code_needed" })
  })
})

describe("a new agent by mobile", () => {
  test("proves the typed mobile, sets a password, and sees no students until the office approves the code", async () => {
    const fullName = names()
    const phone = mobile()
    const started = await joinByMobile(fullName, phone)
    if (started.kind !== "ready") return
    // Linked to the Pending record, which stays Pending.
    expect(await record(started.code)).toMatchObject({ status: "Pending", joined: true })

    const session = await signInByMobile(phone)
    expect((await session.rpc("agent_students", {})).data).toEqual({ state: "not_approved" })
    expect((await session.rpc("current_agent_account").maybeSingle()).data).toEqual({ state: "not_approved", full_name: null, code: null })
    expect(await pendingAgentCode(session)).toEqual({ ok: true, data: started.code })

    // Approving flips the status; nothing else is needed.
    const approved = await (await signedIn(MANAGER)).rpc("approve_marketing_agent", { agent_id: (await record(started.code)).id })
    expect(approved.error).toBeNull()
    const after = await signInByMobile(phone)
    expect((await after.rpc("agent_students", {})).data).toMatchObject({ state: "active" })
    expect(await pendingAgentCode(after)).toEqual({ ok: true, data: null })
  })
})

// A code the office hasn't approved yet, typed as a code holder (owner, 24 Nov
// 2026): it goes on to the choice of how to sign in, as a new agent's does,
// instead of today's claim path, which asked for an email first.
describe("a code the office hasn't approved yet", () => {
  // A Pending record from another browser, as when the person registered on
  // another day and comes back with the code.
  async function pendingCode() {
    const fullName = names()
    const phone = mobile()
    const started = await startNew(fullName, phone, randomUUID())
    if (started.kind !== "ready") throw new Error("not ready")
    return { fullName, phone, code: started.code }
  }

  test("by mobile, the number goes to the mobile on the record, never a typed one, and the login waits for the office", async () => {
    const held = await pendingCode()
    const browser = randomUUID()
    const typed = mobile()
    const started = await startSelfConfirm(secretClient(), { code: held.code, names: held.fullName, phone: typed, browser, ip: null })
    if (!started.ok || started.data.kind !== "ready") throw new Error("not ready")
    expect(started.data.typedMatches).toBe(false)
    const sms = keptSender()
    expect(await sendConfirmationNumber(secretClient(), sms.send, { attempt: started.data.attempt, browser }, words, ENV)).toEqual({
      ok: true,
      data: { kind: "sent", phone: e164(held.phone), onRecord: true, show: false },
    })
    expect(await checkConfirmationNumber(secretClient(), { attempt: started.data.attempt, browser, digits: sms.lastDigits() }, ENV)).toEqual({
      ok: true,
      data: { kind: "right", phone: e164(held.phone) },
    })
    const login = await createPhoneLogin(secretClient(), { attempt: started.data.attempt, browser, phone: e164(held.phone), password: PASSWORD }, 6)
    expect(login.ok).toBe(true)
    expect(await record(held.code)).toMatchObject({ status: "Pending", joined: true })
    const session = await signInByMobile(held.phone)
    expect((await session.rpc("agent_students", {})).data).toEqual({ state: "not_approved" })
  })

  // Owner, 26 Nov 2026 (prototype v6 item 3, 20270131120100).
  test("with short names goes on by the mobile on record only; its email path is today's claim, shut here even when called directly", async () => {
    const held = await pendingCode()
    await asSystem((sql) => sql.query("update public.marketing_agents set full_name = 'NEEMA JUMA' where code = $1", [held.code]))
    const browser = randomUUID()
    const started = await startSelfConfirm(secretClient(), { code: held.code, names: "Neema Juma", phone: mobile(), browser, ip: null })
    expect(started).toMatchObject({ ok: true, data: { kind: "ready", canText: true, typedMatches: false, emailOpen: false, emailClaim: true, pendingCode: held.code } })
    if (!started.ok || started.data.kind !== "ready") return
    const address = `short-${randomUUID().slice(0, 8)}@example.test`
    expect(await setNewAgentEmail(secretClient(), { attempt: started.data.attempt, browser, email: address })).toEqual({ ok: true, data: { kind: "email_closed" } })
    expect(await record(held.code)).toMatchObject({ status: "Pending", email: null })
  })

  // Sol, #546: the code's record_only attempt must not count as this browser's own sign-up.
  test("with short names, typing the code then sending as a new agent from that browser can't open the email path", async () => {
    const held = await pendingCode()
    // One spelling for the record and both sends: the new-agent start resumes
    // only on the exact name, so this reaches the record_only guard itself.
    const short = `Rehema A ${held.fullName.split(" ").at(-1)}`
    await asSystem((sql) => sql.query("update public.marketing_agents set full_name = $2 where code = $1", [held.code, short]))
    const browser = randomUUID()
    const started = await startSelfConfirm(secretClient(), { code: held.code, names: short, phone: held.phone, browser, ip: null })
    expect(started).toMatchObject({ ok: true, data: { kind: "ready", emailClaim: true } })
    expect(await startNew(short, held.phone, browser)).toEqual({ kind: "code_needed" })
    expect(await record(held.code)).toMatchObject({ status: "Pending", email: null })

    // A code with strong names, the same two sends: the browser goes on with
    // the record, as before, since its email path was open already.
    const strong = await pendingCode()
    const other = randomUUID()
    const opened = await startSelfConfirm(secretClient(), { code: strong.code, names: strong.fullName, phone: strong.phone, browser: other, ip: null })
    expect(opened).toMatchObject({ ok: true, data: { kind: "ready", emailOpen: true } })
    expect(await startNew(strong.fullName, strong.phone, other)).toMatchObject({ kind: "ready", code: strong.code })
  })
})

describe("a new agent by email", () => {
  test("never replaces an email the office put on the record while the attempt was open", async () => {
    const browser = randomUUID()
    const started = await startNew(names(), mobile(), browser)
    if (started.kind !== "ready") throw new Error("not ready")
    const office = `office-${randomUUID().slice(0, 8)}@example.test`
    await asSystem((sql) => sql.query("update public.marketing_agents set email = $2 where code = $1", [started.code, office]))
    expect(await setNewAgentEmail(secretClient(), { attempt: started.attempt, browser, email: `other-${randomUUID().slice(0, 8)}@example.test` })).toEqual({
      ok: true,
      data: { kind: "email_unusable" },
    })
    expect(await record(started.code)).toMatchObject({ email: office })
  })
})
