import { describe, expect, it } from "vitest"

import { requestOrigin } from "@/lib/agent-registration"

describe("the Referral link", () => {
  it("falls back to the host header, over http only for a local host", () => {
    expect(requestOrigin(new Headers({ host: "localhost:3282" }))).toBe("http://localhost:3282")
    expect(requestOrigin(new Headers({ host: "127.0.0.1:3100" }))).toBe("http://127.0.0.1:3100")
    expect(requestOrigin(new Headers({ host: "alrahmah.example" }))).toBe("https://alrahmah.example")
  })

  it.each(["", "evil.example/path", "a b", "evil.example@x", "javascript:alert(1)"])("refuses the unusable host %j", (host) => {
    expect(requestOrigin(new Headers(host ? { host } : {}))).toBeNull()
  })
})
