import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

import { signIn } from "@/lib/services/sign-in"

// Cloudflare's dummy Turnstile token, what the always-pass test site key gives.
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX"

type Answer = { data: unknown; error: { message: string; code?: string } | null }

const STAFF_ROW = {
  id: "a1a1a1a1-0000-4000-8000-000000000001",
  full_name: "Test Manager",
  email: "manager@example.test",
  active: true,
  role_name: "Admissions Manager",
  permissions: ["leads.view"],
  super_admin: false,
  managed_role_ids: [],
}
const NO_ROW: Answer = { data: null, error: null }
const STAFF: Answer = { data: STAFF_ROW, error: null }
const AGENT: Answer = { data: { state: "active", full_name: "Neema Juma", code: "NEEMA-01" }, error: null }

// A stand-in for the Supabase SDK, the only boundary these tests fake.
// `staff` and `agent` are what current_staff_member and current_agent_account
// answer once signed in; `staffAnswers` are answers given first, in order.
function fakeSupabase({
  signedIn = false,
  signInError = null as { message: string; code?: string; status?: number } | null,
  staff = NO_ROW,
  agent = NO_ROW,
  staffAnswers = [] as Answer[],
} = {}) {
  let session = signedIn
  const signOut = vi.fn(async () => {
    session = false
    return { error: null }
  })
  const client = {
    auth: {
      signInWithPassword: vi.fn(async () => {
        if (!signInError) session = true
        return { data: {}, error: signInError }
      }),
      getUser: vi.fn(async () =>
        session
          ? { data: { user: { id: "user" } }, error: null }
          : { data: { user: null }, error: { message: "Auth session missing!", status: 400 } },
      ),
      getClaims: vi.fn(async () => (session ? { data: { claims: { sub: "user" } }, error: null } : { data: null, error: null })),
      signOut,
    },
    rpc: vi.fn((fn: string) => ({
      maybeSingle: vi.fn(async () => {
        if (fn === "current_staff_member") return staffAnswers.shift() ?? staff
        if (fn === "current_agent_account") return agent
        return NO_ROW
      }),
    })),
  }
  return { client: client as unknown as SupabaseClient, auth: client.auth, rpc: client.rpc, signOut }
}

describe("signing in on the one sign-in page", () => {
  it("refuses a staff login reached by mobile and ends only this browser's session: staff sign in with their email only", async () => {
    const { client, signOut } = fakeSupabase({ staff: STAFF, agent: AGENT })

    expect(await signIn(client, { phone: "+255712345123" }, "fixture-password", TOKEN)).toEqual({ ok: false, error: "no-account" })
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalledWith({ scope: "local" })
  })

  it("answers a banned login reached by mobile with wrong details, so the number gives nothing away", async () => {
    const banned = { message: "User is banned", code: "user_banned", status: 400 }
    const byMobile = fakeSupabase({ signInError: banned })
    expect(await signIn(byMobile.client, { phone: "+255712345123" }, "wrong-password", TOKEN)).toEqual({
      ok: false,
      error: "invalid-credentials",
    })
    // An email keeps today's answer.
    const byEmail = fakeSupabase({ signInError: banned })
    expect(await signIn(byEmail.client, { email: "neema@example.test" }, "wrong-password", TOKEN)).toEqual({ ok: false, error: "banned" })
  })

  it("sends nothing to Supabase without a Turnstile token", async () => {
    const { client, auth, rpc } = fakeSupabase({ staff: STAFF })

    expect(await signIn(client, { email: "manager@example.test" }, "fixture-password", "")).toEqual({ ok: false, error: "check-pending" })
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it("refuses a deactivated staff member and ends the session, without trying the agent side", async () => {
    const { client, signOut, rpc } = fakeSupabase({ staff: { data: { ...STAFF_ROW, active: false }, error: null }, agent: AGENT })

    expect(await signIn(client, { email: "manager@example.test" }, "fixture-password", TOKEN)).toEqual({ ok: false, error: "deactivated" })
    expect(signOut).toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalledWith("current_agent_account")
  })

  it.each([
    ["switched_off", "switched-off"],
    ["retired", "retired"],
    ["access_off", "access-off"],
  ] as const)("refuses an agent in state %s and ends the session", async (state, error) => {
    const { client, signOut } = fakeSupabase({ agent: { data: { state, full_name: null, code: null }, error: null } })

    expect(await signIn(client, { email: "neema@example.test" }, "fixture-password", TOKEN)).toEqual({ ok: false, error })
    expect(signOut).toHaveBeenCalled()
  })

  it("refuses a login that is neither staff nor agent and ends the session", async () => {
    const { client, signOut } = fakeSupabase()

    expect(await signIn(client, { email: "someone@example.test" }, "fixture-password", TOKEN)).toEqual({ ok: false, error: "no-account" })
    expect(signOut).toHaveBeenCalled()
  })

  it("fails closed when either record can't be read", async () => {
    for (const options of [{ staff: { data: null, error: { message: "connection refused" } } }, { agent: { data: null, error: { message: "connection refused" } } }]) {
      const { client, signOut } = fakeSupabase(options)

      expect(await signIn(client, { email: "someone@example.test" }, "fixture-password", TOKEN)).toEqual({ ok: false, error: "unavailable" })
      expect(signOut).toHaveBeenCalled()
    }
  })
})

describe("host-aware sign-in and wrong-host refusal (#539)", () => {
  it("refuses a code holder on portal only after the password is right, signing out locally only", async () => {
    const { client, signOut } = fakeSupabase({ agent: AGENT })

    expect(await signIn(client, { email: "neema@example.test" }, "fixture-password", TOKEN, "portal")).toEqual({
      ok: false,
      error: "wrong-host",
      expected: "agents",
    })
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalledWith({ scope: "local" })
  })

  it("refuses staff on agents only after the password is right, signing out locally only", async () => {
    const { client, signOut } = fakeSupabase({ staff: STAFF })

    expect(await signIn(client, { email: "manager@example.test" }, "fixture-password", TOKEN, "agents")).toEqual({
      ok: false,
      error: "wrong-host",
      expected: "portal",
    })
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalledWith({ scope: "local" })
  })

  it("never reveals wrong host when the password is wrong", async () => {
    const { client, signOut, rpc } = fakeSupabase({
      signInError: { message: "Invalid login credentials", code: "invalid_credentials" },
      agent: AGENT,
    })

    expect(await signIn(client, { email: "neema@example.test" }, "wrong", TOKEN, "portal")).toEqual({
      ok: false,
      error: "invalid-credentials",
    })
    expect(rpc).not.toHaveBeenCalled()
    expect(signOut).not.toHaveBeenCalled()
  })
})
