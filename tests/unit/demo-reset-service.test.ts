import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"

import { resetDemo } from "@/lib/services/demo-reset"

// The call to public.demo_reset_now(), which only the demo database has
// (scripts/demo-site/demo-reset.sql).

function client(error: { message: string; code?: string } | null) {
  const rpc = vi.fn(async () => ({ data: error ? null : {}, error }))
  return { supabase: { rpc } as unknown as SupabaseClient, rpc }
}

describe("resetDemo", () => {
  it("calls the demo's reset function", async () => {
    const { supabase, rpc } = client(null)
    expect(await resetDemo(supabase)).toEqual({ ok: true, data: null })
    expect(rpc).toHaveBeenCalledWith("demo_reset_now")
  })

  it("passes on the database's refusal and a reset already running", async () => {
    expect(await resetDemo(client({ message: "not_allowed", code: "42501" }).supabase)).toEqual({ ok: false, error: "not-allowed" })
    expect(await resetDemo(client({ message: "reset_running", code: "P0001" }).supabase)).toEqual({ ok: false, error: "running" })
  })

  it("fails where the function doesn't exist, as on production", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const missing = { message: "Could not find the function public.demo_reset_now without parameters in the schema cache", code: "PGRST202" }
    expect(await resetDemo(client(missing).supabase)).toEqual({ ok: false, error: "failed" })
  })
})
