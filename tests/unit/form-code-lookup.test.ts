import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it } from "vitest"

import { formDiscountCodeToKeep } from "@/lib/services/referral"

describe("looking a form's code up", () => {

  it("keeps the typed code when the lookup can't run", async () => {
    const down = {
      rpc: () => ({
        abortSignal() {
          return this
        },
        single: async () => ({ data: null, error: { message: "down" } }),
      }),
    } as unknown as SupabaseClient
    expect(await formDiscountCodeToKeep(down, "EID-2026")).toBe("EID-2026")
  })
})
