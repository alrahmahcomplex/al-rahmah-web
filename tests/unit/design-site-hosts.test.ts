import type { NextConfig } from "next"
import { getRewrittenUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"

import { DESIGN_COOKIE } from "@/lib/design-site/cookie"
import { designToken } from "@/lib/design-site/token"
import { DESIGN_ORIGIN, designRewrites, PUBLIC_ORIGIN } from "@/lib/site-hosts"
import nextConfig from "@/next.config"

// design.alrahmahcomplex.or.tz (design site, prototype v6): its addresses,
// the password gate in front of the design pages, and the kit page's move
// from /staff/kit. The real config is built without DESIGN_SITE_PASSWORD
// here, so it locks every design page; a config with a password is built
// from the same rules for the open cases.

const DESIGN = DESIGN_ORIGIN
const LOCAL = "http://localhost:3000"
const PASSWORD = "sample-password"
const TOKEN = designToken(PASSWORD)

// The design docs' pages (29 Nov 2026), as design. serves them at its root.
const DOCS_PAGES = ["/rules", "/rules/components", "/rules/components/buttons", "/parts/buttons"]

const withPassword: NextConfig = {
  ...nextConfig,
  async rewrites() {
    return { beforeFiles: designRewrites(TOKEN), afterFiles: [], fallback: [] }
  },
}

function open(url: string, options?: { cookies?: Record<string, string> }, config: NextConfig = nextConfig) {
  return unstable_getResponseFromNextConfig({ url, nextConfig: config, ...options })
}

describe("design.alrahmahcomplex.or.tz", () => {

  it("shows the lock screen at the same address to a browser without the password's cookie", async () => {
    for (const cookies of [undefined, { [DESIGN_COOKIE]: "not-the-token" }, { [DESIGN_COOKIE]: designToken("an-old-password") }]) {
      expect(getRewrittenUrl(await open(`${DESIGN}/`, { cookies }, withPassword))).toBe(`${DESIGN}/design-unlock`)
      expect(getRewrittenUrl(await open(`${DESIGN}/connect`, { cookies }, withPassword))).toBe(`${DESIGN}/design-unlock`)
      for (const page of DOCS_PAGES) {
        expect(getRewrittenUrl(await open(`${DESIGN}${page}`, { cookies }, withPassword)), page).toBe(`${DESIGN}/design-unlock`)
        expect(getRewrittenUrl(await open(`${LOCAL}/design${page}`, { cookies }, withPassword)), page).toBe(`${LOCAL}/design-unlock`)
      }
    }
  })

  it("locks every design page when no password is set", async () => {
    expect(getRewrittenUrl(await open(`${DESIGN}/`, { cookies: { [DESIGN_COOKIE]: TOKEN } }))).toBe(`${DESIGN}/design-unlock`)
    expect(getRewrittenUrl(await open(`${LOCAL}/design/connect`, { cookies: { [DESIGN_COOKIE]: TOKEN } }))).toBe(`${LOCAL}/design-unlock`)
    for (const page of DOCS_PAGES) expect(getRewrittenUrl(await open(`${DESIGN}${page}`, { cookies: { [DESIGN_COOKIE]: TOKEN } })), page).toBe(`${DESIGN}/design-unlock`)
  })

  it("is kept out of search results", async () => {
    const response = await open(`${DESIGN}/`)
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect((await open(`${PUBLIC_ORIGIN}/`)).headers.get("x-robots-tag")).toBeNull()
  })
})
