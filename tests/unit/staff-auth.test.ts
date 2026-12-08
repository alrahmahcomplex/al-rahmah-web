import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

import { acceptInvite, getStaffUser, requirePermission } from "@/lib/services/staff-auth"

const MANAGER_ROW = {
  id: "a1a1a1a1-0000-4000-8000-000000000001",
  full_name: "Test Manager",
  email: "manager@example.test",
  active: true,
  role_name: "Admissions Manager",
  permissions: ["leads.view", "agents.approve"],
  super_admin: false,
  managed_role_ids: ["7e000000-0000-4000-8000-000000000001"],
}

type StaffRecordResponse = { data: unknown; error: { message: string; code?: string } | null }

// A stand-in for the Supabase SDK: the only boundary these tests fake.
// `staffRecord` is what `current_staff_member` answers once signed in;
// `staffRecords`, when given, are its answers to successive calls.
// `startSignedIn` says whether the browser holds a session before the call;
// signing in, or using a link, starts one. `agentAccount` is what
// `current_agent_account` answers, for a browser signed in as an agent.
function fakeSupabase({
  startSignedIn = true,
  agentAccount = { data: null, error: null } as StaffRecordResponse,
  signInError = null as { message: string; code?: string } | null,
  staffRecord = { data: MANAGER_ROW, error: null } as StaffRecordResponse,
  staffRecords = undefined as StaffRecordResponse[] | undefined,
  sessionUser = true,
  getUserError = null as { message: string; status?: number } | null,
  verifyError = null as { message: string; code?: string; status?: number } | null,
  updateError = null as { message: string; code?: string; status?: number } | null,
  // What getClaims answers while a session is held; `claimsThrow` makes it throw.
  claims = { data: { claims: { sub: "user" } }, error: null } as { data: unknown; error: unknown },
  claimsThrow = null as Error | null,
} = {}) {
  const calls: string[] = []
  let signedIn = startSignedIn
  const maybeSingle = vi.fn()
  for (const response of staffRecords ?? []) maybeSingle.mockResolvedValueOnce(response)
  maybeSingle.mockResolvedValue(staffRecords?.at(-1) ?? staffRecord)
  const signOut = vi.fn().mockResolvedValue({ error: null })
  const client = {
    auth: {
      signInWithPassword: vi.fn(async () => {
        if (!signInError) signedIn = true
        return { data: signInError ? { user: null } : { user: { id: "user" } }, error: signInError }
      }),
      getUser: vi.fn(async () =>
        signedIn && sessionUser
          ? { data: { user: { id: "user" } }, error: null }
          : { data: { user: null }, error: signedIn ? getUserError : { message: "Auth session missing!", status: 400 } },
      ),
      getClaims: vi.fn(async () => {
        if (claimsThrow) throw claimsThrow
        return signedIn && sessionUser ? claims : { data: null, error: null }
      }),
      signOut,
      verifyOtp: vi.fn(async () => {
        calls.push("verifyOtp")
        if (!verifyError) signedIn = true
        return verifyError ? { data: { user: null }, error: verifyError } : { data: { user: { id: "invitee" } }, error: null }
      }),
      updateUser: vi.fn(async () => {
        calls.push("updateUser")
        return { data: {}, error: updateError }
      }),
    },
    rpc: vi.fn((fn: string) => {
      calls.push(fn)
      if (fn === "current_agent_account") return { maybeSingle: vi.fn().mockResolvedValue(agentAccount) }
      return { maybeSingle }
    }),
  }
  return { client: client as unknown as SupabaseClient, signOut, rpc: client.rpc, auth: client.auth, calls }
}

// A browser with no session yet, as on the sign-in page or an invite link.
function signedOut(options: Parameters<typeof fakeSupabase>[0] = {}) {
  return fakeSupabase({ startSignedIn: false, ...options })
}

describe("getStaffUser", () => {
  // A forged, expired or unverifiable token, or an outage while checking it,
  // never reaches the staff record read.
  it("fails closed as signed out when the session token fails its check", async () => {
    for (const claims of [
      { data: null, error: { name: "AuthInvalidJwtError", message: "Invalid JWT signature", status: 400 } },
      { data: null, error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 } },
      { data: null, error: { name: "AuthRetryableFetchError", message: "fetch failed", status: 0 } },
      { data: { claims: { sub: "" } }, error: null },
      { data: { claims: {} }, error: null },
    ]) {
      const { client, rpc } = fakeSupabase({ claims })

      expect(await getStaffUser(client)).toEqual({ ok: false, error: "signed-out" })
      expect(rpc).not.toHaveBeenCalled()
    }
  })

  it("fails closed as signed out when checking the token throws", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    const { client, rpc } = fakeSupabase({ claimsThrow: new TypeError("crypto failed") })

    expect(await getStaffUser(client)).toEqual({ ok: false, error: "signed-out" })
    expect(rpc).not.toHaveBeenCalled()
    quiet.mockRestore()
  })

  it("refuses a session whose staff member has since been deactivated", async () => {
    const { client } = fakeSupabase({
      staffRecord: { data: { ...MANAGER_ROW, active: false, permissions: [] }, error: null },
    })

    expect(await getStaffUser(client)).toEqual({ ok: false, error: "deactivated" })
  })

  it("fails closed when the staff record cannot be read", async () => {
    const { client } = fakeSupabase({
      staffRecord: { data: null, error: { message: "connection refused" } },
    })

    expect(await getStaffUser(client)).toEqual({ ok: false, error: "unavailable" })
  })
})

describe("requirePermission", () => {
  it("is forbidden when their role does not hold the permission", async () => {
    const { client } = fakeSupabase()

    expect(await requirePermission(client, "payments.record")).toEqual({ ok: false, error: "forbidden" })
  })
})

describe("acceptInvite", () => {
  it("refuses while this browser is signed in as a Discount code holder, leaving the token unused", async () => {
    const { client, auth } = fakeSupabase({
      staffRecord: { data: null, error: null },
      agentAccount: { data: { state: "active" }, error: null },
    })

    expect(await acceptInvite(client, "hash-1", "a-new-password")).toEqual({ ok: false, error: "agent-session" })
    expect(auth.verifyOtp).not.toHaveBeenCalled()
    expect(auth.updateUser).not.toHaveBeenCalled()
  })

  it("signs out someone deactivated before accepting, keeping the password for if they are reactivated", async () => {
    const { client, calls, signOut } = signedOut({
      staffRecord: { data: { ...MANAGER_ROW, active: false, permissions: [] }, error: null },
    })

    expect(await acceptInvite(client, "hash-1", "a-new-password")).toEqual({ ok: false, error: "deactivated" })
    expect(calls).toEqual(["verifyOtp", "updateUser", "current_staff_member"])
    expect(signOut).toHaveBeenCalled()
  })

  it("refuses a retry when someone else is signed in, and changes nobody's password", async () => {
    const { client, calls } = fakeSupabase()

    expect(await acceptInvite(client, "hash-1", "a-new-password", { verifiedUserId: "the-invitee" })).toEqual({
      ok: false,
      error: "invalid-link",
    })
    expect(calls).toEqual(["current_staff_member"])
  })
})
