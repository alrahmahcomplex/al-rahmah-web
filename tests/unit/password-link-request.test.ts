import { beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => ({ order: [] as string[] }))
const stubs = vi.hoisted(() => ({
  limit: vi.fn(),
  turnstile: vi.fn(),
  decide: vi.fn(),
  send: vi.fn(),
  client: vi.fn(),
  after: vi.fn(),
  headers: { value: new Headers() },
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => stubs.headers.value }))
vi.mock("next/server", () => ({ after: (work: () => unknown) => stubs.after(work) }))
vi.mock("@/lib/rate-limit", () => ({
  checkPublicFormLimit: (input: unknown) => {
    calls.order.push("firewall")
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
vi.mock("@/utils/supabase/admin", () => ({
  passwordResetSender: () => "reset-sender",
  agentInviteSender: () => "agent-invite-sender",
  inviteSender: () => "staff-invite-sender",
}))
vi.mock("@/lib/services/password-link-requests", async (original) => ({
  ...(await original<typeof import("@/lib/services/password-link-requests")>()),
  decidePasswordLink: (...args: unknown[]) => {
    calls.order.push("database")
    return stubs.decide(...args)
  },
  sendPasswordLink: (...args: unknown[]) => stubs.send(...args),
}))

import { requestPasswordLink } from "@/app/discount-code/link-request-actions"
import { DEFAULT_LINK_LIMITS, readLinkLimits } from "@/lib/services/password-link-requests"

function posted(fields: Record<string, string> = {}) {
  const data = new FormData()
  data.set("cf-turnstile-response", "token-from-widget")
  data.set("form", "agent-reset")
  data.set("email", " Amani@Example.test ")
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  calls.order = []
  stubs.headers.value = new Headers({ "x-real-ip": "203.0.113.7", host: "alrahmah.example", "x-forwarded-proto": "https" })
  stubs.limit.mockReset().mockResolvedValue("allowed")
  stubs.turnstile.mockReset().mockResolvedValue({ ok: true, data: null })
  stubs.client.mockReset().mockReturnValue({ secret: "client" })
  stubs.decide.mockReset().mockResolvedValue({ ok: true, data: { kind: "none" } })
  stubs.send.mockReset().mockResolvedValue({ ok: true, data: null })
  stubs.after.mockReset()
})

describe("requesting a password link", () => {
  it("stops at a failed Turnstile check before the firewall or the database", async () => {
    stubs.turnstile.mockResolvedValue({ ok: false, error: "failed" })
    expect(await requestPasswordLink(posted())).toEqual({ status: "check-failed" })
    expect(calls.order).toEqual(["turnstile"])
  })

  it("stops at the firewall before the database", async () => {
    stubs.limit.mockResolvedValue("limited")
    expect(await requestPasswordLink(posted())).toEqual({ status: "rate-limited" })
    expect(calls.order).toEqual(["turnstile", "firewall"])
  })
})

describe("the configured limits", () => {
  it.each([undefined, "", "ten", "-1", "2.5"])("falls back to the default for %j, never to no limit", (value) => {
    expect(readLinkLimits({ AGENT_LINK_PER_EMAIL_LIMIT: value, PUBLIC_EMAIL_HOURLY_BUDGET: value })).toEqual(DEFAULT_LINK_LIMITS)
  })
})
