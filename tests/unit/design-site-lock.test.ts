// @vitest-environment node
import { describe, expect, it } from "vitest"

import { POST } from "@/app/design-api/lock/route"
import { DESIGN_COOKIE } from "@/lib/design-site/cookie"

// The lock pill's form posts to /design-api/lock: the answer clears the
// cookie and sends the browser back to the page it was on, on this site only.

const HERE = { origin: "http://localhost:3000" }

const lock = (next?: string, headers: Record<string, string> = HERE) => {
  const body = new FormData()
  if (next !== undefined) body.set("next", next)
  return POST(new Request("http://localhost:3000/design-api/lock", { method: "POST", body, headers }))
}

describe("locking the design site", () => {
  it("clears the cookie and goes back to the page the browser was on", async () => {
    const response = await lock("/design/parts/buttons")
    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("/design/parts/buttons")
    const cookie = response.headers.get("set-cookie") ?? ""
    expect(cookie).toContain(`${DESIGN_COOKIE}=;`)
    expect(cookie).toContain("Max-Age=0")
    expect(cookie).toContain("Path=/")
    expect(cookie).toContain("HttpOnly")
  })

  it("goes only to a path on this site: anything else is the first page", async () => {
    for (const next of ["//evil.example/x", "https://evil.example", "/\\evil.example", "javascript:alert(1)", "/design?next=//evil.example", ""]) {
      expect((await lock(next)).headers.get("location"), next).toBe("/")
    }
    expect((await lock()).headers.get("location")).toBe("/")
    // A body that is not a form still locks.
    const bare = await POST(new Request("http://localhost:3000/design-api/lock", { method: "POST", headers: HERE }))
    expect(bare.status).toBe(303)
    expect(bare.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("locks only for this site's own page: another site's form is refused and the cookie stays", async () => {
    const others: Record<string, string>[] = [{ origin: "https://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, {}]
    for (const headers of others) {
      const response = await lock("/design", headers)
      expect(response.status, JSON.stringify(headers)).toBe(403)
      expect(response.headers.get("set-cookie"), JSON.stringify(headers)).toBeNull()
    }
    // Behind the host's proxy the site's own name comes in x-forwarded-host.
    const proxied = await lock("/", { origin: "https://design.alrahmahcomplex.or.tz", "x-forwarded-host": "design.alrahmahcomplex.or.tz" })
    expect(proxied.status).toBe(303)
    // A browser that sends no Origin says where the post came from in Sec-Fetch-Site.
    expect((await lock("/", { "sec-fetch-site": "same-origin" })).status).toBe(303)
  })
})
