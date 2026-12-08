import { getRedirectUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"

import nextConfig from "@/next.config"

// An invite sent from the Supabase dashboard lands on the site root. The
// redirect in next.config.ts sends it on to /auth/confirm before the home page
// renders.
function open(url: string) {
  return unstable_getResponseFromNextConfig({ url, nextConfig })
}

describe("the site root", () => {
  it("forwards an invite link to /auth/confirm, query and all", async () => {
    const response = await open("https://school.example/?token_hash=abc123&type=invite")

    expect(response.status).toBe(307)
    expect(getRedirectUrl(response)).toBe("https://school.example/auth/confirm?token_hash=abc123&type=invite")
  })

  it("forwards a reset link to the shared reset page, query and all (#265)", async () => {
    const response = await open("https://school.example/?token_hash=abc123&type=recovery")

    expect(response.status).toBe(307)
    expect(getRedirectUrl(response)).toBe("https://school.example/auth/reset-password?token_hash=abc123&type=recovery")
  })
})
