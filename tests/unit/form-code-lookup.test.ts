import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it } from "vitest"

import { formDiscountCodeToKeep } from "@/lib/services/referral"

// The Admission form's code lookup (#403): as typed first, then without the
// hyphen the code box adds, for Promo codes, which never hold one.

describe("the lookup before sending", () => {
  it("gives up after its deadline and keeps the code as typed, so a stalled read never holds up an application", async () => {
    let aborted = false
    const stalled = {
      rpc: () => ({
        abortSignal(signal: AbortSignal) {
          signal.addEventListener("abort", () => (aborted = true))
          return this
        },
        single: () => new Promise(() => {}),
      }),
    } as unknown as SupabaseClient
    const started = Date.now()
    expect(await formDiscountCodeToKeep(stalled, "EID-2026", 50)).toBe("EID-2026")
    expect(Date.now() - started).toBeLessThan(1000)
    expect(aborted).toBe(true)
  })
})
