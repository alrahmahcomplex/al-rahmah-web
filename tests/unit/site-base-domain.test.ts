import type { NextConfig } from "next"
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { baseDomainFrom } from "@/lib/site-hosts"

// One build-time setting, NEXT_PUBLIC_SITE_BASE_DOMAIN, names the domain a
// deployment's hosts are built from. Unset, it is the school's own domain and
// nothing changes. The demo sites set demo.alrahmahcomplex.or.tz and get the
// same app on their own hosts.

vi.mock("server-only", () => ({}))
const DEMO = "demo.alrahmahcomplex.or.tz"

type Hosts = typeof import("@/lib/site-hosts")

// The app as a deployment with this setting builds it. `undefined` is a
// deployment that sets nothing.
async function deployment(baseDomain: string | undefined) {
  vi.resetModules()
  if (baseDomain === undefined) vi.stubEnv("NEXT_PUBLIC_SITE_BASE_DOMAIN", undefined)
  else vi.stubEnv("NEXT_PUBLIC_SITE_BASE_DOMAIN", baseDomain)
  const hosts: Hosts = await import("@/lib/site-hosts")
  const nextConfig: NextConfig = (await import("@/next.config")).default
  const open = (url: string, options?: { cookies?: Record<string, string> }) => unstable_getResponseFromNextConfig({ url, nextConfig, ...options })
  return { hosts, nextConfig, open }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe("the setting's value", () => {

  // A typo would put the wrong address in every redirect and emailed link, so
  // the build stops instead of guessing.
  it.each([
    "https://demo.alrahmahcomplex.or.tz",
    "demo.alrahmahcomplex.or.tz/",
    "demo.alrahmahcomplex.or.tz/apply",
    "demo.alrahmahcomplex.or.tz:443",
    "demo.alrahmahcomplex.or.tz.",
    ".demo.alrahmahcomplex.or.tz",
    "demo..alrahmahcomplex.or.tz",
    "demo alrahmahcomplex.or.tz",
    "demo_site.alrahmahcomplex.or.tz",
    "-demo.alrahmahcomplex.or.tz",
    "demo-.alrahmahcomplex.or.tz",
    "*.alrahmahcomplex.or.tz",
    "localhost",
    "demo.alrahmahcomplex.or.tz,evil.example",
    "demo.alrahmahcomplex.or.tz@evil.example",
    "demo.alrahmahcomplex.or.tz?x=1",
    "demo.alrahmahcomplex.or.tz#x",
    "127.0.0.1",
    `${"a".repeat(64)}.example.com`,
    `${"a.".repeat(126)}com`,
    // 247 characters: with portal. in front it would pass the 253 a host name may hold.
    `${"a".repeat(61)}.${"b".repeat(61)}.${"c".repeat(61)}.${"d".repeat(57)}.com`,
  ])("refuses %j", (value) => {
    expect(() => baseDomainFrom(value)).toThrow(/NEXT_PUBLIC_SITE_BASE_DOMAIN must be a domain name/)
  })
})

describe("a deployment that sets nothing (production)", () => {

  it("sends no noindex header of its own: only the design site's", async () => {
    const { hosts, nextConfig } = await deployment(undefined)

    expect(hosts.copyDeploymentHeaders()).toEqual([])
    expect(await nextConfig.headers?.()).toEqual([
      { source: "/:path*", headers: [{ key: "Referrer-Policy", value: "strict-origin" }] },
      {
        source: "/:path*",
        has: [{ type: "host", value: "design\\.alrahmahcomplex\\.or\\.tz" }],
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ])
  })
})

describe("a deployment on demo.alrahmahcomplex.or.tz", () => {

  it("keeps every page out of search results, on its own hosts and its vercel.app address", async () => {
    const { open } = await deployment(DEMO)

    for (const url of [`https://${DEMO}/`, `https://${DEMO}/apply`, `https://portal.${DEMO}/auth`, `https://agents.${DEMO}/discount-code`, `https://design.${DEMO}/`, "https://al-rahmah-demo.vercel.app/"]) {
      expect((await open(url)).headers.get("x-robots-tag"), url).toBe("noindex, nofollow")
    }
  })
})
