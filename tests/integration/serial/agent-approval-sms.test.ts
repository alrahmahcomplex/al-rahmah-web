import { randomInt, randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { approvalSms, sendApprovalSms } from "@/lib/services/agent-approval-sms"
import {
  checkConfirmationNumber,
  createPhoneLogin,
  sendConfirmationNumber,
  startNewAgentSelfConfirm,
} from "@/lib/services/agent-self-confirm"
import { approveAgent } from "@/lib/services/marketing-agents"
import type { SmsSender } from "@/lib/services/sms"

import { asSystem, secretClient, signedIn } from "../../support/db"
import { MANAGER } from "../../support/fixtures"

// The approval SMS (owner request 2026-11-28) against local Supabase.
// Serial: new agents choose how to sign in only while self-confirm is on,
// which the other serial files switch for the whole database.

const ENV = { OTP_HMAC_SECRET: "test-only-hmac-secret-for-self-confirm-0123456789" }

async function setSelfConfirm(enabled: boolean) {
  await asSystem((sql) => sql.query("select public.set_agent_self_confirm($1)", [enabled]))
}

beforeAll(() => setSelfConfirm(true))
afterAll(() => setSelfConfirm(true))

const mobile = () => `07${String(randomInt(10_000_000, 100_000_000))}`
const e164 = (local: string) => `+255${local.slice(1)}`
const names = () => `Zawadi Idhini ${String.fromCharCode(65 + randomInt(0, 26))}${randomUUID().replace(/[^a-z]/g, "").slice(0, 6)}`

function keptSender() {
  const sent: { to: string; message: string }[] = []
  const send: SmsSender = async (to, message) => {
    sent.push({ to, message })
    return { ok: true, data: { requestId: `kept-${sent.length}` } }
  }
  return { send, sent }
}

async function agentIdOf(code: string): Promise<string> {
  return asSystem(async (sql) => (await sql.query<{ id: string }>("select id from public.marketing_agents where code = $1", [code])).rows[0].id)
}

// A brand-new agent who signs up by mobile: Pending, with a phone login.
async function newAgentByMobile() {
  const phone = mobile()
  const browser = randomUUID()
  const started = await startNewAgentSelfConfirm(secretClient(), { fullName: names(), phone, whatsapp: "", browser, ip: null })
  if (!started.ok || started.data.kind !== "ready") throw new Error("not ready")
  const { attempt, code } = started.data
  const numbers = keptSender()
  await sendConfirmationNumber(secretClient(), numbers.send, { attempt, browser }, (digits) => `namba ${digits}`, ENV)
  const digits = /(\d{6})/.exec(numbers.sent.at(-1)?.message ?? "")?.[1] ?? ""
  const right = await checkConfirmationNumber(secretClient(), { attempt, browser, digits }, ENV)
  if (!right.ok || right.data.kind !== "right") throw new Error("number not right")
  const login = await createPhoneLogin(secretClient(), { attempt, browser, phone: e164(phone), password: "approval-sms-password" }, 6)
  if (!login.ok) throw new Error("no login")
  return { id: await agentIdOf(code), phone }
}

async function approve(agentId: string) {
  const approved = await approveAgent(await signedIn(MANAGER), agentId)
  if (!approved.ok) throw new Error(`not approved: ${approved.error}`)
}

async function approvalSends(agentId: string) {
  return asSystem(async (sql) => (await sql.query("select to_phone, result from public.sms_sends where agent_id = $1 and kind = 'approved'", [agentId])).rows)
}

describe("the approval SMS", () => {
  test("goes once to the mobile a new agent signs in with, after the Manager approves them", async () => {
    const agent = await newAgentByMobile()
    // A different mobile on the record: the SMS still goes to the login's.
    // A joined agent's mobile is locked, so the triggers are off for this.
    await asSystem(async (sql) => {
      await sql.query("set local session_replication_role = replica")
      await sql.query("update public.marketing_agents set phone = $2 where id = $1", [agent.id, e164(mobile())])
    })
    const sms = keptSender()
    // Still Pending: nothing to send.
    expect(await sendApprovalSms(secretClient(), sms.send, agent.id)).toEqual({ ok: true, data: { kind: "none" } })

    await approve(agent.id)
    expect(await sendApprovalSms(secretClient(), sms.send, agent.id)).toEqual({ ok: true, data: { kind: "sent", phone: e164(agent.phone) } })
    expect(sms.sent).toEqual([{ to: e164(agent.phone).slice(1), message: approvalSms() }])
    expect(await approvalSends(agent.id)).toEqual([{ to_phone: e164(agent.phone), result: "sent" }])

    // Asked again, nothing more goes.
    expect(await sendApprovalSms(secretClient(), sms.send, agent.id)).toEqual({ ok: true, data: { kind: "none" } })
    expect(sms.sent).toHaveLength(1)
  })
})
