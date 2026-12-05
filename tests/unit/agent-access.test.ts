import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

import { getAgentAccess } from "@/lib/services/agent-access"

function client(result: { data: unknown; error: unknown }): SupabaseClient {
  return { rpc: vi.fn(async () => result) } as unknown as SupabaseClient
}

describe("getAgentAccess", () => {
  it("reads the state and who changed it", async () => {
    const result = await getAgentAccess(
      client({
        data: [{ enabled: true, changed_at: "2026-11-05T07:30:00Z", changed_by_kind: "staff", changed_by_name: "Test Manager" }],
        error: null,
      }),
    )
    expect(result).toEqual({
      ok: true,
      data: { enabled: true, changedAt: "2026-11-05T07:30:00Z", changedBy: { kind: "staff", name: "Test Manager" } },
    })
  })

  it("is forbidden without leads.view or a session, and unavailable otherwise", async () => {
    expect(await getAgentAccess(client({ data: null, error: { message: "not_permitted" } }))).toEqual({ ok: false, error: "forbidden" })
    expect(await getAgentAccess(client({ data: null, error: { message: "denied", code: "42501" } }))).toEqual({
      ok: false,
      error: "forbidden",
    })
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await getAgentAccess(client({ data: null, error: { message: "boom" } }))).toEqual({ ok: false, error: "unavailable" })
    expect(await getAgentAccess(client({ data: [], error: null }))).toEqual({ ok: false, error: "unavailable" })
  })
})
