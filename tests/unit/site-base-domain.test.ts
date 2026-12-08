import type { NextConfig } from "next"
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { afterEach, describe, expect, it, vi } from "vitest"

// One build-time setting, NEXT_PUBLIC_SITE_BASE_DOMAIN, names the domain a
// deployment's hosts are built from. Unset, it is the school's own domain and
// nothing changes. The demo sites set demo.alrahmahcomplex.or.tz and get the
// same app on their own hosts.

vi.mock("server-only", () => ({}))

const SCHOOL = "alrahmahcomplex.or.tz"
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

// Every routing rule the config hands Next.js, as text.
async function rules(nextConfig: NextConfig): Promise<string> {
  return JSON.stringify({
    headers: await nextConfig.headers?.(),
    redirects: await nextConfig.redirects?.(),
    rewrites: await nextConfig.rewrites?.(),
  })
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe("the setting's value", () => {
  it("stops the build on a bad value", async () => {
    await expect(deployment("https://demo.alrahmahcomplex.or.tz")).rejects.toThrow(/NEXT_PUBLIC_SITE_BASE_DOMAIN/)
  })
})

describe("a deployment on demo.alrahmahcomplex.or.tz", () => {
  // The same app: every rule production has, with only the domain changed,
  // plus the one header that keeps the copy out of search results.
  it("has production's rules with only the domain changed, plus noindex on every page", async () => {
    const production = await deployment(undefined)
    const productionRules = JSON.parse(await rules(production.nextConfig))
    const demo = await deployment(DEMO)
    const demoRules = JSON.parse(await rules(demo.nextConfig))

    const noindex = { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }
    expect(demoRules.headers.at(-1)).toEqual(noindex)
    demoRules.headers.pop()

    const renamed = JSON.stringify(productionRules)
      // A host condition is a regular expression, so its dots are escaped.
      .replaceAll(JSON.stringify("alrahmahcomplex\\.or\\.tz").slice(1, -1), JSON.stringify("demo\\.alrahmahcomplex\\.or\\.tz").slice(1, -1))
      .replaceAll(SCHOOL, DEMO)
      // The second pass also renamed the conditions the first one had done.
      .replaceAll("demo\\\\.demo.", "demo\\\\.")
    expect(JSON.stringify(demoRules)).toBe(renamed)
    expect(JSON.stringify(demoRules)).not.toContain("demo.demo")
  })

  it("keeps every page out of search results, on its own hosts and its vercel.app address", async () => {
    const { open } = await deployment(DEMO)

    for (const url of [`https://${DEMO}/`, `https://${DEMO}/apply`, `https://portal.${DEMO}/auth`, `https://agents.${DEMO}/discount-code`, `https://design.${DEMO}/`, "https://al-rahmah-demo.vercel.app/"]) {
      expect((await open(url)).headers.get("x-robots-tag"), url).toBe("noindex, nofollow")
    }
  })
})
