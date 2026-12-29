import { randomInt, randomUUID } from "node:crypto"
import { createServer, type Server } from "node:http"

import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { agentsSigningInWithMobile, saveAgentCells } from "@/lib/services/agent-cells"
import { editAgent } from "@/lib/services/agent-edit"
import { createAgent } from "@/lib/services/marketing-agents"

import { anonClient, asSystem, secretClient, signedIn, TEST_CAPTCHA_TOKEN } from "../../support/db"
import { MANAGER } from "../../support/fixtures"

// Edit agent moves the login of an agent who signs in with their mobile
// (#668, spec #666 decision 5), in the same transaction as the record.
// Serial: local Auth hands every text to the Send SMS hook on port 3100 (the
// e2e port, free under the shared lock and in CI's integration job), and a
// stand-in listens there for the sign-in code, sending nothing. The hook
// route itself has its own test (send-sms-hook.test.ts).


function mobile() {
  return `+2557${String(randomInt(10_000_000, 100_000_000))}`
}
const local = (e164: string) => `0${e164.slice(4)}`

// `loginPhone` puts another number on the login than on the record.
async function agentWithMobileLogin(loginPhone?: string) {
  const address = `edit-phone-${randomUUID().slice(0, 8)}@example.test`
  const phone = mobile()
  const created = await createAgent(await signedIn(MANAGER), {
    fullName: `NEEMA SIMU ${randomUUID().slice(0, 8).toUpperCase()}`,
    phone: local(phone),
    whatsapp: "",
    email: address,
    code: "",
  })
  if (!created.ok || created.data.kind !== "created") throw new Error(`could not create: ${JSON.stringify(created)}`)
  // A login that carries the agent's mobile, as self-confirm makes one.
  const login = await secretClient().auth.admin.createUser({
    email: address,
    phone: (loginPhone ?? phone).slice(1),
    password: "fixture-password",
    email_confirm: true,
    phone_confirm: true,
  })
  if (login.error || !login.data.user) throw new Error(`could not create the login: ${login.error?.message}`)
  return { id: created.data.agent.id, fullName: created.data.agent.fullName, code: created.data.agent.code, address, phone, userId: login.data.user.id }
}

async function signInByPassword(phone: string) {
  const client = anonClient()
  const { data, error } = await client.auth.signInWithPassword({ phone: phone.slice(1), password: "fixture-password", options: { captchaToken: TEST_CAPTCHA_TOKEN } })
  return error ? null : (data.user?.id ?? null)
}

async function loginState(userId: string) {
  return asSystem(async (sql) => {
    const found = await sql.query<{ phone: string | null; confirmed: boolean; identity_phones: string[] }>(
      `select u.phone, u.phone_confirmed_at is not null as confirmed,
              coalesce((select array_agg(i.identity_data ->> 'phone') from auth.identities i where i.user_id = u.id and i.provider = 'phone'), '{}') as identity_phones
       from auth.users u where u.id = $1`,
      [userId],
    )
    return found.rows[0]
  })
}

describe("a mobile change on an agent who signs in with it", () => {
  test("moves the login to the new number: it signs in by password and by SMS code there, and the old number finds nothing", async () => {
    const agent = await agentWithMobileLogin()
    expect(await signInByPassword(agent.phone)).toBe(agent.userId)

    const newNumber = mobile()
    // The last code Auth handed the hook, by the number it was for.
    const codes = new Map<string, string>()
    const hook: Server = createServer((request, response) => {
      let body = ""
      request.on("data", (chunk) => (body += chunk))
      request.on("end", () => {
        try {
          const sent = JSON.parse(body) as { user?: { phone?: string }; sms?: { otp?: string } }
          if (sent.user?.phone && sent.sms?.otp) codes.set(sent.user.phone, sent.sms.otp)
        } catch {
          // Not a hook call; answered all the same.
        }
        response.writeHead(200, { "content-type": "application/json" })
        response.end("{}")
      })
    })
    await new Promise<void>((listening, failed) => {
      hook.once("error", failed)
      hook.listen(3100, "0.0.0.0", () => listening())
    })

    try {
      const saved = await editAgent(await signedIn(MANAGER), agent.id, {
        fullName: agent.fullName,
        phone: local(newNumber),
        whatsapp: "",
        email: agent.address,
        code: agent.code,
      })
      expect(saved.ok && saved.data).toMatchObject({ changed: ["phone"], loginMoved: true, agent: { phone: newNumber } })

      const state = await loginState(agent.userId)
      expect(state.phone).toBe(newNumber.slice(1))
      expect(state.confirmed).toBe(true)
      expect(state.identity_phones.length).toBeGreaterThan(0)
      expect(state.identity_phones.every((phone) => phone === newNumber.slice(1))).toBe(true)

      expect(await signInByPassword(newNumber)).toBe(agent.userId)
      expect(await signInByPassword(agent.phone)).toBeNull()

      const byCode = anonClient()
      const asked = await byCode.auth.signInWithOtp({ phone: newNumber.slice(1), options: { shouldCreateUser: false, captchaToken: TEST_CAPTCHA_TOKEN } })
      expect(asked.error).toBeNull()
      const verified = await byCode.auth.verifyOtp({ phone: newNumber.slice(1), token: codes.get(newNumber.slice(1)) ?? "", type: "sms" })
      expect(verified.error).toBeNull()
      expect(verified.data.user?.id).toBe(agent.userId)

      const oldNumber = await anonClient().auth.signInWithOtp({
        phone: agent.phone.slice(1),
        options: { shouldCreateUser: false, captchaToken: TEST_CAPTCHA_TOKEN },
      })
      // No login has the old number: Auth refuses before any text is tried.
      expect(oldNumber.error?.code).toBe("otp_disabled")
    } finally {
      await new Promise((closed) => hook.close(closed))
    }
  })

  test("refuses a number another login holds, and moves nothing", async () => {
    const agent = await agentWithMobileLogin()
    // Another agent's login carries a number their record doesn't.
    const taken = mobile()
    await agentWithMobileLogin(taken)

    const refused = await editAgent(await signedIn(MANAGER), agent.id, {
      fullName: agent.fullName,
      phone: local(taken),
      whatsapp: "",
      email: agent.address,
      code: agent.code,
    })
    expect(refused).toEqual({ ok: false, error: { kind: "phone-taken", phone: local(taken), holder: null } })
    expect((await loginState(agent.userId)).phone).toBe(agent.phone.slice(1))
    expect(await signInByPassword(agent.phone)).toBe(agent.userId)
  })

  test("changed in the table, moves the same way, and the Save check knows it will; a number another login holds moves nothing", async () => {
    const agent = await agentWithMobileLogin()
    const manager = await signedIn(MANAGER)
    expect(await agentsSigningInWithMobile(manager, [agent.id])).toEqual({ ok: true, data: new Set([agent.id]) })

    const taken = mobile()
    await agentWithMobileLogin(taken)
    const refused = await saveAgentCells(manager, agent.id, [{ field: "phone", from: agent.phone, to: taken }], null)
    expect(refused).toEqual({ ok: true, data: [{ field: "phone", outcome: "refused", code: "edit", error: { kind: "phone-taken", phone: taken, holder: null } }] })
    expect(await signInByPassword(agent.phone)).toBe(agent.userId)

    const newNumber = mobile()
    expect(await saveAgentCells(manager, agent.id, [{ field: "phone", from: agent.phone, to: newNumber }], null)).toEqual({ ok: true, data: [{ field: "phone", outcome: "saved" }] })
    const state = await loginState(agent.userId)
    expect(state.phone).toBe(newNumber.slice(1))
    expect(state.identity_phones.every((phone) => phone === newNumber.slice(1))).toBe(true)
    expect(await signInByPassword(newNumber)).toBe(agent.userId)
    expect(await signInByPassword(agent.phone)).toBeNull()
  })
})
