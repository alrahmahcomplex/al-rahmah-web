import { afterEach, describe, expect, it, vi } from "vitest"

import { supabaseEnv } from "@/utils/supabase/env"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("supabaseEnv", () => {

  it("names the missing variables when the key is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55421")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "")

    expect(() => supabaseEnv()).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set/,
    )
  })
})
