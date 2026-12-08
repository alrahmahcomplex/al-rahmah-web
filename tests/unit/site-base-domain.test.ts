
import { afterEach, describe, expect, it, vi } from "vitest"

import { baseDomainFrom } from "@/lib/site-hosts"

// One build-time setting, NEXT_PUBLIC_SITE_BASE_DOMAIN, names the domain a
// deployment's hosts are built from. Unset, it is the school's own domain and
// nothing changes. The demo sites set demo.alrahmahcomplex.or.tz and get the
// same app on their own hosts.

vi.mock("server-only", () => ({}))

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
