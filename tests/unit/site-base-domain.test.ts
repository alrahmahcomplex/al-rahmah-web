import type { NextConfig } from "next"
import { getRedirectUrl, getRewrittenUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { baseDomainFrom, DEFAULT_BASE_DOMAIN } from "@/lib/site-hosts"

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
  it.each([undefined, "", "   "])("is the school's own domain when it is %j", (value) => {
    expect(DEFAULT_BASE_DOMAIN).toBe(SCHOOL)
    expect(baseDomainFrom(value)).toBe(SCHOOL)
  })

  it.each([
    [DEMO, DEMO],
    ["  Demo.AlRahmahComplex.or.tz ", DEMO],
    ["example.com", "example.com"],
    ["a-b.example.co.tz", "a-b.example.co.tz"],
  ])("reads %j as %s", (value, domain) => {
    expect(baseDomainFrom(value)).toBe(domain)
  })

  it("takes a base as long as still leaves room for portal. in front of it", () => {
    const longest = `${"a".repeat(61)}.${"b".repeat(61)}.${"c".repeat(61)}.${"d".repeat(56)}.com`

    expect(longest).toHaveLength(246)
    expect(baseDomainFrom(longest)).toBe(longest)
  })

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

  it("stops the build on a bad value", async () => {
    await expect(deployment("https://demo.alrahmahcomplex.or.tz")).rejects.toThrow(/NEXT_PUBLIC_SITE_BASE_DOMAIN/)
  })
})

describe("a deployment that sets nothing (production)", () => {
  it("serves the school's four hosts, spelled out", async () => {
    const { hosts } = await deployment(undefined)

    expect(hosts.BASE_DOMAIN).toBe("alrahmahcomplex.or.tz")
    expect(hosts.PUBLIC_HOST).toBe("alrahmahcomplex.or.tz")
    expect(hosts.PORTAL_HOST).toBe("portal.alrahmahcomplex.or.tz")
    expect(hosts.AGENTS_HOST).toBe("agents.alrahmahcomplex.or.tz")
    expect(hosts.DESIGN_HOST).toBe("design.alrahmahcomplex.or.tz")
    expect(hosts.PUBLIC_ORIGIN).toBe("https://alrahmahcomplex.or.tz")
    expect(hosts.PORTAL_ORIGIN).toBe("https://portal.alrahmahcomplex.or.tz")
    expect(hosts.AGENTS_ORIGIN).toBe("https://agents.alrahmahcomplex.or.tz")
    expect(hosts.DESIGN_ORIGIN).toBe("https://design.alrahmahcomplex.or.tz")
  })

  it("has the same rules as one that names the school's domain itself", async () => {
    const unset = await rules((await deployment(undefined)).nextConfig)
    const named = await rules((await deployment(SCHOOL)).nextConfig)

    expect(named).toBe(unset)
  })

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

  it("treats the demo hosts as any other host: nothing moves, links stay put", async () => {
    const { hosts, open } = await deployment(undefined)

    for (const origin of [`https://${DEMO}`, `https://portal.${DEMO}`, `https://agents.${DEMO}`]) {
      for (const path of ["/staff", "/auth", "/discount-code", "/home", "/apply?ref=AJM-407", "/manifest.webmanifest"]) {
        expect(getRedirectUrl(await open(`${origin}${path}`))).toBeNull()
      }
      expect(hosts.hostAudience(origin)).toBe("both")
      expect(hosts.portalOrigin(origin)).toBe(origin)
      expect(hosts.agentsOrigin(origin)).toBe(origin)
      expect(hosts.publicSiteOrigin(origin)).toBe(origin)
    }
  })
})

describe("a deployment on demo.alrahmahcomplex.or.tz", () => {
  it("builds its four hosts from the setting", async () => {
    const { hosts } = await deployment(DEMO)

    expect(hosts.PUBLIC_ORIGIN).toBe("https://demo.alrahmahcomplex.or.tz")
    expect(hosts.PORTAL_ORIGIN).toBe("https://portal.demo.alrahmahcomplex.or.tz")
    expect(hosts.AGENTS_ORIGIN).toBe("https://agents.demo.alrahmahcomplex.or.tz")
    expect(hosts.DESIGN_ORIGIN).toBe("https://design.demo.alrahmahcomplex.or.tz")
  })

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

  it("moves each page to its own demo host", async () => {
    const { open } = await deployment(DEMO)
    const [site, portal, agents] = [`https://${DEMO}`, `https://portal.${DEMO}`, `https://agents.${DEMO}`]

    for (const [from, to] of [
      [`${site}/staff/applicants/7f1c?tab=history`, `${portal}/staff/applicants/7f1c?tab=history`],
      [`${site}/auth/confirm?token_hash=abc123&type=invite`, `${portal}/auth/confirm?token_hash=abc123&type=invite`],
      [`${site}/?token_hash=abc123&type=recovery`, `${portal}/auth/reset-password?token_hash=abc123&type=recovery`],
      [`${site}/discount-code?code=AJM-407`, `${agents}/discount-code?code=AJM-407`],
      [`${site}/manifest.webmanifest`, `${portal}/manifest.webmanifest`],
      [`${portal}/`, `${portal}/auth`],
      [`${portal}/home`, `${agents}/home`],
      [`${portal}/apply?ref=AJM-407`, `${site}/apply?ref=AJM-407`],
      [`${agents}/`, `${agents}/auth`],
      [`${agents}/staff`, `${portal}/staff`],
      [`${agents}/apply?ref=AJM-407`, `${site}/apply?ref=AJM-407`],
      [`${agents}/?token_hash=abc123&type=invite`, `${agents}/discount-code/set-password?token_hash=abc123&type=invite`],
    ]) {
      const response = await open(from)
      expect(response.status, from).toBe(307)
      expect(getRedirectUrl(response), from).toBe(to)
    }
    expect(getRewrittenUrl(await open(`${site}/apply`))).toBe(`${site}/by-language/first/apply`)
    expect(getRewrittenUrl(await open(`${agents}/manifest.webmanifest`))).toBe(`${agents}/agents-manifest.webmanifest`)
    expect(getRewrittenUrl(await open(`${agents}/icons/icon-192.png`))).toBe(`${agents}/agents/icons/icon-192.png`)
    expect(getRewrittenUrl(await open(`${portal}/manifest.webmanifest`))).toBeNull()
  })

  // The school's hosts never reach this deployment; if one did, it would be
  // one site like a Preview, and no link would be sent there.
  it.each([`https://${SCHOOL}`, `https://portal.${SCHOOL}`, `https://agents.${SCHOOL}`, "https://al-rahmah-demo.vercel.app", "https://evil.demo.alrahmahcomplex.or.tz", "https://portalXdemo.alrahmahcomplex.or.tz"])(
    "moves nothing on %s",
    async (origin) => {
      const { hosts, open } = await deployment(DEMO)

      for (const path of ["/staff", "/auth", "/discount-code", "/home", "/apply?ref=AJM-407", "/"]) {
        expect(getRedirectUrl(await open(`${origin}${path}`))).toBeNull()
      }
      expect(getRewrittenUrl(await open(`${origin}/manifest.webmanifest`))).toBeNull()
      expect(hosts.hostAudience(origin)).toBe("both")
      expect(hosts.portalOrigin(origin)).toBe(origin)
      expect(hosts.agentsOrigin(origin)).toBe(origin)
      expect(hosts.publicSiteOrigin(origin)).toBe(origin)
    },
  )

  it("gives each demo host its own kind of sign-in, and sends links to the demo hosts", async () => {
    const { hosts } = await deployment(DEMO)
    const [site, portal, agents] = [`https://${DEMO}`, `https://portal.${DEMO}`, `https://agents.${DEMO}`]

    expect(hosts.hostAudience(`portal.${DEMO}`)).toBe("portal")
    expect(hosts.hostAudience(`agents.${DEMO}`)).toBe("agents")
    expect(hosts.hostAudience(DEMO)).toBe("both")
    expect(hosts.requestHostAudience(new Headers({ "x-forwarded-host": `agents.${DEMO}`, host: "localhost:3000" }))).toBe("agents")
    for (const origin of [site, portal, agents]) {
      expect(hosts.publicSiteOrigin(origin)).toBe(site)
      expect(hosts.portalOrigin(origin)).toBe(portal)
      expect(hosts.agentsOrigin(origin)).toBe(agents)
    }
  })

  it("keeps every page out of search results, on its own hosts and its vercel.app address", async () => {
    const { open } = await deployment(DEMO)

    for (const url of [`https://${DEMO}/`, `https://${DEMO}/apply`, `https://portal.${DEMO}/auth`, `https://agents.${DEMO}/discount-code`, `https://design.${DEMO}/`, "https://al-rahmah-demo.vercel.app/"]) {
      expect((await open(url)).headers.get("x-robots-tag"), url).toBe("noindex, nofollow")
    }
  })

  it("names its own hosts in the words and links people see", async () => {
    await deployment(DEMO)
    const { HOME_URL } = await import("@/components/brand/copy")
    const { LOGIN_COPY: COPY } = await import("@/app/auth/copy")
    const { referralLink } = await import("@/lib/agent-registration")

    expect(HOME_URL).toBe("https://demo.alrahmahcomplex.or.tz/")
    expect(COPY.en.staffHere).toBe("This is a staff account. Staff sign in at portal.demo.alrahmahcomplex.or.tz.")
    expect(COPY.en.agentHere).toBe("This account holds a Discount code. Your pages are now at agents.demo.alrahmahcomplex.or.tz.")
    expect(referralLink(`https://agents.${DEMO}`, "AJM-407")).toBe("https://demo.alrahmahcomplex.or.tz/apply?ref=AJM-407")
  })

  // One SMS is one 160-character GSM-7 message (fitsOneSms); a longer one is
  // refused before it is sent, and the demo address is five characters longer.
  it("still fits the approval SMS in one message", async () => {
    await deployment(DEMO)
    const { approvalSms } = await import("@/lib/services/agent-approval-sms")
    const { fitsOneSms } = await import("@/lib/services/sms")

    expect(approvalSms()).toContain("https://agents.demo.alrahmahcomplex.or.tz/auth")
    expect(fitsOneSms(approvalSms())).toBe(true)
  })
})

describe("the words and links production shows", () => {
  it("are the school's own, spelled out", async () => {
    await deployment(undefined)
    const { HOME_URL } = await import("@/components/brand/copy")
    const { LOGIN_COPY: COPY } = await import("@/app/auth/copy")

    expect(HOME_URL).toBe("https://alrahmahcomplex.or.tz/")
    expect(COPY.en.staffHere).toBe("This is a staff account. Staff sign in at portal.alrahmahcomplex.or.tz.")
    expect(COPY.en.agentHere).toBe("This account holds a Discount code. Your pages are now at agents.alrahmahcomplex.or.tz.")
  })
})
