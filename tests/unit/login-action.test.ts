import { beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ limit: vi.fn(), signIn: vi.fn(), redirect: vi.fn(), headers: new Headers({ "x-real-ip": "203.0.113.7", host: "alrahmah.example" }) }))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({
  headers: async () => stubs.headers,
}))
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    stubs.redirect(path)
    throw new Error("NEXT_REDIRECT")
  },
}))
vi.mock("@/lib/rate-limit", () => ({ checkPublicFormLimit: (input: unknown) => stubs.limit(input) }))
vi.mock("@/lib/services/sign-in", () => ({ HOME: { staff: "/staff", agent: "/home" }, signIn: (...args: unknown[]) => stubs.signIn(...args) }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({ session: "client" }) }))

import { signIn } from "@/app/auth/actions"

// Cloudflare's dummy Turnstile token, what the always-pass test site key gives.
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX"

function posted(email: string, password = "fixture-password", token = TOKEN) {
  const data = new FormData()
  data.set("login", email)
  data.set("password", password)
  if (token) data.set("cf-turnstile-response", token)
  return data
}

beforeEach(() => {
  stubs.headers = new Headers({ "x-real-ip": "203.0.113.7", host: "alrahmah.example" })
  stubs.limit.mockReset().mockResolvedValue("allowed")
  stubs.signIn.mockReset().mockResolvedValue({ ok: true, data: "agent" })
  stubs.redirect.mockReset()
})

describe("the one sign-in form", () => {
  it("passes the production host audience to signIn", async () => {
    stubs.headers = new Headers({ "x-real-ip": "203.0.113.7", host: "agents.alrahmahcomplex.or.tz" })
    await expect(signIn(null, posted("neema@example.test"))).rejects.toThrow("NEXT_REDIRECT")
    expect(stubs.signIn).toHaveBeenCalledWith({ session: "client" }, { email: "neema@example.test" }, "fixture-password", TOKEN, "agents")
  })

  it("answers rate-limited, not wrong password, and never tries the password, when the limit is reached", async () => {
    stubs.limit.mockResolvedValue("limited")

    expect(await signIn(null, posted("neema@example.test"))).toEqual({ error: "rate-limited" })
    expect(stubs.signIn).not.toHaveBeenCalled()
  })

  it("answers check-pending without a Turnstile token, counting nothing and sending nothing", async () => {
    expect(await signIn(null, posted("neema@example.test", "fixture-password", ""))).toEqual({ error: "check-pending" })
    expect(stubs.limit).not.toHaveBeenCalled()
    expect(stubs.signIn).not.toHaveBeenCalled()
  })
})
