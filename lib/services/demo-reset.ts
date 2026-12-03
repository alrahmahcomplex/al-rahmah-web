import type { SupabaseClient } from "@supabase/supabase-js"

import type { Result } from "./result"

// The staff menu's Reset demo (docs/agents/hosted-services.md, "Demo
// reset"). public.demo_reset_now() exists only on the demo database: its
// script, never a migration, makes it. It checks the demo marker and the
// signed-in person's lifecycle.intervene, then runs demo_reset.reset().
// Anywhere else the call finds no such function and fails.
export type DemoResetError = "not-allowed" | "running" | "failed"

export async function resetDemo(supabase: SupabaseClient): Promise<Result<null, DemoResetError>> {
  const { error } = await supabase.rpc("demo_reset_now")
  if (!error) return { ok: true, data: null }
  if (error.message === "not_allowed") return { ok: false, error: "not-allowed" }
  if (error.message === "reset_running") return { ok: false, error: "running" }
  console.error("Could not reset the demo", error)
  return { ok: false, error: "failed" }
}
