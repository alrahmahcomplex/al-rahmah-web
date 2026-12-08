import { getRedirectUrl, getRewrittenUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"

import {
  AGENT_PATHS,
  AGENTS_ORIGIN,
  allowsSignedInAs,
  crossHostRedirects,
  PORTAL_ORIGIN,
  PUBLIC_ORIGIN,
  requestHostAudience,
  STAFF_PATHS,
} from "@/lib/site-hosts"
import nextConfig from "@/next.config"

// The three production hosts (#497, #539).
const PUBLIC = PUBLIC_ORIGIN
const PORTAL = PORTAL_ORIGIN
const AGENTS = AGENTS_ORIGIN

function open(url: string, options?: { headers?: Record<string, string>; cookies?: Record<string, string> }) {
  return unstable_getResponseFromNextConfig({ url, nextConfig, ...options })
}

describe("the public site", () => {
  // On Vercel, `/staff/:path*` with nothing after the prefix sends /staff to
  // /staff/, and Next.js then redirects that a second time. Each bare prefix
  // has its own rule, and no rule can end in an empty `:path*`.
  it("sends each bare staff and agent prefix in one hop without trailing :path*", () => {
    const rules = crossHostRedirects()
    for (const path of STAFF_PATHS) {
      expect(rules).toContainEqual(expect.objectContaining({ source: path, destination: `${PORTAL}${path}` }))
    }
    for (const path of AGENT_PATHS) {
      expect(rules).toContainEqual(expect.objectContaining({ source: path, destination: `${AGENTS}${path}` }))
    }
    expect(rules.filter((rule) => rule.destination.endsWith(":path*"))).toEqual([])
  })

  it("still serves the cached copies of / and /apply (ADR 0006)", async () => {
    expect(getRewrittenUrl(await open(`${PUBLIC}/`))).toBe(`${PUBLIC}/by-language/first`)
    expect(getRewrittenUrl(await open(`${PUBLIC}/apply?ref=AJM-407`))).toBe(`${PUBLIC}/by-language/first/apply?ref=AJM-407`)
  })
})

describe("the staff portal", () => {
  it("serves the portal's cached copy of /auth/forgot-password and keeps portal icons", async () => {
    expect(getRewrittenUrl(await open(`${PORTAL}/auth/forgot-password`))).toBe(`${PORTAL}/by-language/first/auth/forgot-password`)
    expect(getRewrittenUrl(await open(`${PORTAL}/manifest.webmanifest`))).toBeNull()
    expect(getRewrittenUrl(await open(`${PORTAL}/favicon.ico`))).toBeNull()
    expect(getRewrittenUrl(await open(`${PORTAL}/icons/icon-192.png`))).toBeNull()
  })
})

describe("the agents app", () => {
  it.each([
    "/staff",
    "/staff/applicants/7f1c?tab=history",
    "/auth/confirm?token_hash=abc123&type=invite",
  ])("sends staff %s to the portal in one hop", async (path) => {
    const response = await open(`${AGENTS}${path}`)

    expect(response.status).toBe(307)
    expect(getRedirectUrl(response)).toBe(`${PORTAL}${path}`)
  })
})

// Next.js reads a host condition as a regular expression, so an unescaped dot
// would match any character.
describe("hosts that only look like ours", () => {
  it.each([
    "https://alrahmahcomplexXorXtz",
    "https://alrahmahcomplex-or-tz",
    "https://portalXalrahmahcomplex.or.tz",
    "https://portal-alrahmahcomplex-or-tz",
    "https://agentsXalrahmahcomplex.or.tz",
    "https://agents-alrahmahcomplex-or-tz",
    "https://evil.alrahmahcomplex.or.tz",
    "https://alrahmahcomplex.or.tz.evil.example",
  ])("%s moves nothing and rewrites no app icon", async (origin) => {
    for (const path of ["/staff", "/auth", "/discount-code", "/home", "/apply?ref=AJM-407", "/"]) {
      expect(getRedirectUrl(await open(`${origin}${path}`))).toBeNull()
    }
    expect(getRewrittenUrl(await open(`${origin}/manifest.webmanifest`))).toBeNull()
    expect(getRewrittenUrl(await open(`${origin}/favicon.ico`))).toBeNull()
  })
})

describe("host audience classification", () => {
  it("prefers x-forwarded-host over host", () => {
    expect(requestHostAudience(new Headers({ "x-forwarded-host": "agents.alrahmahcomplex.or.tz", host: "localhost:3000" }))).toBe("agents")
    expect(requestHostAudience(new Headers({ host: "portal.alrahmahcomplex.or.tz" }))).toBe("portal")
    expect(requestHostAudience(new Headers({ host: "localhost:3000" }))).toBe("both")
  })

  it("checks which kind of account each host allows", () => {
    expect(allowsSignedInAs("portal", "staff")).toBe(true)
    expect(allowsSignedInAs("portal", "agent")).toBe(false)
    expect(allowsSignedInAs("agents", "agent")).toBe(true)
    expect(allowsSignedInAs("agents", "staff")).toBe(false)
    expect(allowsSignedInAs("both", "staff")).toBe(true)
    expect(allowsSignedInAs("both", "agent")).toBe(true)
  })
})
