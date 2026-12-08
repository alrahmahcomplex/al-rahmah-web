import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const checkRateLimit = vi.hoisted(() => vi.fn())
vi.mock("@vercel/firewall", () => ({ checkRateLimit }))

import { createHash } from "node:crypto"

import { checkPublicFormLimit } from "@/lib/rate-limit"

const sha = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32)

function requestHeaders(ip: string | null = "198.51.100.7") {
  const headers = new Headers({ host: "alrahmah.example" })
  if (ip) headers.set("x-real-ip", ip)
  return headers
}

beforeEach(() => {
  vi.stubEnv("VERCEL", "1")
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  checkRateLimit.mockReset()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("checkPublicFormLimit", () => {
  it("limits the form when the firewall reports it blocked", async () => {
    checkRateLimit.mockResolvedValueOnce({ rateLimited: true, error: "blocked" })

    await expect(checkPublicFormLimit({ headers: requestHeaders(), key: "admission" })).resolves.toBe("limited")
  })

  it("lets the form through and logs when the SDK throws", async () => {
    checkRateLimit.mockRejectedValueOnce(new Error("Unexpected rate-limit API response status 'public-forms': 500"))

    await expect(checkPublicFormLimit({ headers: requestHeaders(), key: "admission" })).resolves.toBe("allowed")
    expect(console.warn).toHaveBeenCalled()
  })

  it("lets the form through and logs when the client IP is unknown, rather than share one bucket", async () => {
    await expect(checkPublicFormLimit({ headers: requestHeaders(null), key: "admission" })).resolves.toBe("allowed")
    expect(checkRateLimit).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalled()
  })

  it("adds a hash of the person's normalised contact to the key, never the contact itself", async () => {
    checkRateLimit.mockResolvedValue({ rateLimited: false })
    const headers = requestHeaders()

    await checkPublicFormLimit({ headers, key: "agent-sign-in", subject: "  Neema@Example.TEST " })

    const { rateLimitKey } = checkRateLimit.mock.calls[0][1]
    expect(rateLimitKey).toBe(`agent-sign-in:198.51.100.7:${sha("neema@example.test")}`)
    expect(rateLimitKey).not.toContain("neema")
  })
})
