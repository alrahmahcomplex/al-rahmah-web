"use server"

import { revalidatePath } from "next/cache"

import { resetDemo } from "@/lib/services/demo-reset"
import { requirePermission } from "@/lib/services/staff-auth"
import { IS_DEMO_SITE } from "@/lib/site-hosts"
import { createClient } from "@/utils/supabase/server"

// The staff menu's Reset demo (prototype PpFUDfvznis7PQTW68iaGS, owner
// 2026-12-03). Only the demo deployment runs it, and only for staff whose
// role holds lifecycle.intervene: the same rule the menu shows it by, and
// the database checks again.
export async function resetDemoNow(): Promise<{ ok: boolean }> {
  if (!IS_DEMO_SITE) return { ok: false }
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "lifecycle.intervene")
  if (!allowed.ok) return { ok: false }
  const result = await resetDemo(supabase)
  if (!result.ok) return { ok: false }
  revalidatePath("/staff", "layout")
  return { ok: true }
}
