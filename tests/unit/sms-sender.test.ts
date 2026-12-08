import { describe, expect, test, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { beemSender, smsSender } from "@/lib/services/sms"

const KEYS = { apiKey: "key-1", secretKey: "secret-1", senderId: "AL-RAHMAH" }

function answering(status: number, body: unknown) {
  return vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }))
}

describe("Beem's answer must prove the message was taken", () => {
  test.each([
    ["no request id", { successful: true, code: 100, request_id: null }],
    ["no valid recipient", { successful: true, code: 100, request_id: 12, valid: 0, invalid: 1 }],
    ["an empty request id", { successful: true, code: 100, request_id: " " }],
    ["successful false", { successful: false, code: 100, request_id: 12 }],
    ['successful "false"', { successful: "false", code: 100, request_id: 12 }],
    ["no successful at all", { code: 100, request_id: 12 }],
  ])("code 100 with %s is not a send", async (_case, body) => {
    const send = beemSender(KEYS, answering(200, body) as unknown as typeof fetch)
    await expect(send("255712345123", "x")).resolves.toEqual({ ok: false, error: "unreadable_answer" })
  })
})

describe("smsSender", () => {
  test("without the keys it refuses every send unless the fake is asked for against a local database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const info = vi.spyOn(console, "info").mockImplementation(() => {})
    const LOCAL = "http://127.0.0.1:55421"
    const HOSTED = "https://abcdefgh.supabase.co"
    for (const env of [
      {},
      { VERCEL_ENV: "preview" },
      { VERCEL_ENV: "production" },
      { SMS_FAKE: "true", NEXT_PUBLIC_SUPABASE_URL: LOCAL },
      { SMS_FAKE: "1" },
      // A production runtime that lost VERCEL_ENV still talks to the hosted project.
      { SMS_FAKE: "1", NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: HOSTED },
      { SMS_FAKE: "1", VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: LOCAL },
      { SMS_FAKE: "1", NEXT_PUBLIC_SUPABASE_URL: "not a url" },
    ]) {
      await expect(smsSender(env)("255712345123", "x")).resolves.toEqual({ ok: false, error: "beem_keys_missing" })
    }
    await expect(smsSender({ SMS_FAKE: "1", NEXT_PUBLIC_SUPABASE_URL: LOCAL })("255712345123", "x")).resolves.toEqual({
      ok: true,
      data: { requestId: "fake-1" },
    })
    // CI and e2e serve a production build against local Supabase: still the fake.
    await expect(
      smsSender({ SMS_FAKE: "1", NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "http://localhost:55421" })("255712345123", "x"),
    ).resolves.toEqual({ ok: true, data: { requestId: "fake-1" } })
    expect(info).toHaveBeenCalledTimes(2)
  })
})

// The demo sites' invented families (+255 700 0xx xxx) never reach Beem on
// the demo deployment; production sends to every number as before.
describe("smsSender on the demo sites", () => {
  const KEYS = { BEEM_API_KEY: "k", BEEM_SECRET_KEY: "s", BEEM_SENDER_ID: "AL-RAHMAH", VERCEL_ENV: "production" }
  const INVENTED = ["255700000601", "255700010101", "255700020048", "255700099999"]
  const REAL = ["255712345123", "255700100000", "255700012", "255654321098"]

  async function withBeem(run: (fetchMock: ReturnType<typeof answering>) => Promise<void>) {
    const fetchMock = answering(200, { successful: true, code: 100, request_id: 7 })
    vi.stubGlobal("fetch", fetchMock)
    try {
      await run(fetchMock)
    } finally {
      vi.unstubAllGlobals()
    }
  }

  test("the demo never calls Beem for an invented number, and answers as if it went", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {})
    await withBeem(async (fetchMock) => {
      const send = smsSender({ ...KEYS, NEXT_PUBLIC_SITE_BASE_DOMAIN: "demo.alrahmahcomplex.or.tz" })
      for (const to of INVENTED) await expect(send(to, "x")).resolves.toEqual({ ok: true, data: { requestId: "demo-not-sent" } })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(info).toHaveBeenCalledTimes(INVENTED.length)
    })
  })

  test("the demo sends every other number through Beem", async () => {
    await withBeem(async (fetchMock) => {
      const send = smsSender({ ...KEYS, NEXT_PUBLIC_SITE_BASE_DOMAIN: "Demo.AlRahmahComplex.or.tz" })
      for (const to of REAL) await expect(send(to, "x")).resolves.toEqual({ ok: true, data: { requestId: "7" } })
      expect(fetchMock).toHaveBeenCalledTimes(REAL.length)
    })
  })
})
