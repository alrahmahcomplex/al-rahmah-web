import { beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => ({ order: [] as string[] }))
const stubs = vi.hoisted(() => ({
  limit: vi.fn(),
  turnstile: vi.fn(),
  register: vi.fn(),
  client: vi.fn(),
  estimate: vi.fn(),
  headers: { value: new Headers() },
  // Self-confirm's starts (#503): unavailable unless a test says otherwise, so
  // today's sign-up path answers as before.
  begin: vi.fn(),
  beginNew: vi.fn(),
  claimNames: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => stubs.headers.value }))
vi.mock("@/lib/rate-limit", () => ({
  checkPublicFormLimit: (input: unknown) => {
    calls.order.push("rate-limit")
    return stubs.limit(input)
  },
}))
vi.mock("@/lib/turnstile", () => ({
  verifyTurnstile: (input: unknown) => {
    calls.order.push("turnstile")
    return stubs.turnstile(input)
  },
}))
vi.mock("@/utils/supabase/public-form", () => ({ publicFormClient: () => stubs.client() }))
vi.mock("@/lib/services/agent-sign-up", () => ({
  signUpAgent: (...args: unknown[]) => {
    calls.order.push("service")
    return stubs.register(...args)
  },
}))

vi.mock("@/lib/services/referral", async (original) => ({
  ...(await original<typeof import("@/lib/services/referral")>()),
  estimateDiscountCode: (...args: unknown[]) => stubs.estimate(...args),
}))

vi.mock("@/app/discount-code/self-confirm-browser", () => ({
  beginSelfConfirm: (...args: unknown[]) => stubs.begin(...args),
  beginNewAgentSelfConfirm: (...args: unknown[]) => stubs.beginNew(...args),
  claimNamesCheck: (...args: unknown[]) => stubs.claimNames(...args),
}))

import { registerAsAgent } from "@/app/discount-code/actions"

function posted(fields: Record<string, string> = {}) {
  const data = new FormData()
  data.set("cf-turnstile-response", "token-from-widget")
  data.set("firstName", "Rehema")
  data.set("middleName", "Ali")
  data.set("lastName", "Juma")
  data.set("phone", "0712 345 678")
  data.set("whatsapp", "")
  data.set("email", "Rehema@Example.test")
  data.set("has_code", "no")
  data.set("code", "")
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const send = (data: FormData) => registerAsAgent({ status: "idle" }, data)

beforeEach(() => {
  calls.order = []
  stubs.headers.value = new Headers({
    "x-real-ip": "203.0.113.7",
    host: "alrahmah.example",
    "x-forwarded-host": "alrahmah.example",
    "x-forwarded-proto": "https",
  })
  stubs.limit.mockReset().mockResolvedValue("allowed")
  stubs.turnstile.mockReset().mockResolvedValue({ ok: true, data: null })
  stubs.client.mockReset().mockReturnValue({ secret: "client" })
  stubs.register.mockReset().mockResolvedValue({ ok: true, data: { kind: "registered", code: "RJ-407", email: "rehema@example.test" } })
  // A new code is Pending: it takes nothing off yet.
  stubs.estimate.mockReset().mockResolvedValue({ ok: true, data: { state: "pending", amount: 50000 } })
  stubs.begin.mockReset().mockResolvedValue({ kind: "unavailable" })
  stubs.beginNew.mockReset().mockResolvedValue({ kind: "unavailable" })
  stubs.claimNames.mockReset().mockResolvedValue("ok")
})

describe("registering for a Discount code", () => {
  it("runs the rate limit, then Turnstile, then registers, and returns the code and its link", async () => {
    const state = await send(posted())

    expect(calls.order).toEqual(["rate-limit", "turnstile", "service"])
    expect(state).toEqual({
      status: "registered",
      code: "RJ-407",
      link: "https://alrahmah.example/apply?ref=RJ-407",
      email: "rehema@example.test",
      discount: null,
    })
    expect(stubs.limit).toHaveBeenCalledWith({ headers: stubs.headers.value, key: "agent", subject: "Rehema@Example.test" })
    expect(stubs.turnstile).toHaveBeenCalledWith({
      token: "token-from-widget",
      action: "agent",
      remoteIp: "203.0.113.7",
      hostname: "alrahmah.example",
    })
    expect(stubs.register).toHaveBeenCalledWith(
      { secret: "client" },
      { fullName: "REHEMA ALI JUMA", phone: "0712 345 678", whatsapp: null, email: "rehema@example.test", hasCode: false, code: null },
    )
  })

  it("names what an Approved code takes off now, for the share message, and nothing when the lookup fails", async () => {
    stubs.register.mockResolvedValue({ ok: true, data: { kind: "claimed", code: "RJ-407" } })
    stubs.estimate.mockResolvedValue({ ok: true, data: { state: "approved", amount: 35000 } })
    expect(await send(posted({ has_code: "yes", code: "RJ-407" }))).toMatchObject({ status: "claimed", discount: 15000 })
    expect(stubs.estimate).toHaveBeenCalledWith({ secret: "client" }, "RJ-407", { signal: expect.any(AbortSignal) })

    stubs.estimate.mockResolvedValue({ ok: false, error: "unavailable" })
    expect(await send(posted({ has_code: "yes", code: "RJ-407" }))).toMatchObject({ status: "claimed", discount: null })
    stubs.estimate.mockRejectedValue(new Error("aborted"))
    expect(await send(posted({ has_code: "yes", code: "RJ-407" }))).toMatchObject({ status: "claimed", discount: null })
    stubs.estimate.mockResolvedValue({ ok: true, data: { state: "switched_off", amount: 50000 } })
    expect(await send(posted({ has_code: "yes", code: "RJ-407" }))).toMatchObject({ status: "claimed", discount: null })
  })

  it("stops at the rate limit, before Turnstile, writing nothing", async () => {
    stubs.limit.mockResolvedValue("limited")
    expect(await send(posted())).toEqual({ status: "rate-limited" })
    expect(calls.order).toEqual(["rate-limit"])
  })

  it.each(["missing", "failed", "unavailable"])("refuses as check-failed when Turnstile says %s, writing nothing", async (error) => {
    stubs.turnstile.mockResolvedValue({ ok: false, error })
    expect(await send(posted())).toEqual({ status: "check-failed" })
    expect(calls.order).toEqual(["rate-limit", "turnstile"])
  })

  it("answers unavailable, never a raw error, when registering throws", async () => {
    stubs.register.mockRejectedValue(new Error("fetch failed: secret details"))
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await send(posted())).toEqual({ status: "unavailable" })
    error.mockRestore()
  })

  it("answers unavailable when the secret key isn't set, writing nothing", async () => {
    stubs.client.mockReturnValue(null)
    expect(await send(posted())).toEqual({ status: "unavailable" })
    expect(stubs.register).not.toHaveBeenCalled()
  })
})

// Self-confirm's order (#503 slice 4d-b): the form sends no email, flow=self-confirm.
describe("in self-confirm's order", () => {

  it("the choice's email path sends today's claim straight away, starting no attempt", async () => {
    stubs.register.mockResolvedValue({ ok: true, data: { kind: "claimed", code: "RJ-407" } })
    const state = await send(posted({ flow: "claim", has_code: "yes", code: "RJ-407" }))
    expect(state).toMatchObject({ status: "claimed", code: "RJ-407" })
    expect(stubs.begin).not.toHaveBeenCalled()
    expect(stubs.beginNew).not.toHaveBeenCalled()
    expect(stubs.claimNames).toHaveBeenCalledWith({ code: "RJ-407", names: "REHEMA ALI JUMA" })
    expect(stubs.register).toHaveBeenCalled()
  })

  // Fable, #546: the claim skipped self-confirm's start, so its names lock is checked first.
  it.each([
    ["locked", { status: "self-confirm-locked" }],
    ["name_mismatch", { status: "name-mismatch" }],
    ["unavailable", { status: "unavailable" }],
  ])("the choice's claim answering the names check %s sends nothing", async (named, state) => {
    stubs.claimNames.mockResolvedValue(named)
    expect(await send(posted({ flow: "claim", has_code: "yes", code: "RJ-407" }))).toEqual(state)
    expect(stubs.register).not.toHaveBeenCalled()
  })
})
