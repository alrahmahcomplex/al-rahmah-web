import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The staff menu's Reset demo, server side: only the demo deployment runs it,
// only for lifecycle.intervene, and the database answers are passed on.

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/utils/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }))
vi.mock("@/lib/services/staff-auth", () => ({ requirePermission: vi.fn() }))
vi.mock("@/lib/services/demo-reset", () => ({ resetDemo: vi.fn() }))

async function load(baseDomain: string | undefined) {
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_SITE_BASE_DOMAIN", baseDomain)
  const { resetDemoNow } = await import("@/app/staff/demo-reset-actions")
  const { requirePermission } = await import("@/lib/services/staff-auth")
  const { resetDemo } = await import("@/lib/services/demo-reset")
  const { createClient } = await import("@/utils/supabase/server")
  return { resetDemoNow, requirePermission: vi.mocked(requirePermission), resetDemo: vi.mocked(resetDemo), createClient: vi.mocked(createClient) }
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllEnvs())

describe("on production", () => {
  for (const baseDomain of [undefined, "", "alrahmahcomplex.or.tz", "example.org"]) {
    it(`refuses before it reads anything (base domain ${JSON.stringify(baseDomain)})`, async () => {
      const m = await load(baseDomain)
      m.requirePermission.mockResolvedValue({ ok: true, data: null as never })
      m.resetDemo.mockResolvedValue({ ok: true, data: null })

      expect(await m.resetDemoNow()).toEqual({ ok: false })
      expect(m.createClient).not.toHaveBeenCalled()
      expect(m.resetDemo).not.toHaveBeenCalled()
    })
  }

  it("marks the deployment as not the demo", async () => {
    vi.resetModules()
    vi.stubEnv("NEXT_PUBLIC_SITE_BASE_DOMAIN", "")
    expect((await import("@/lib/site-hosts")).IS_DEMO_SITE).toBe(false)
  })
})

describe("on the demo", () => {
  it("resets for staff whose role holds lifecycle.intervene", async () => {
    const m = await load("demo.alrahmahcomplex.or.tz")
    m.requirePermission.mockResolvedValue({ ok: true, data: null as never })
    m.resetDemo.mockResolvedValue({ ok: true, data: null })

    expect(await m.resetDemoNow()).toEqual({ ok: true })
    expect(m.requirePermission).toHaveBeenCalledWith(expect.anything(), "lifecycle.intervene")
    expect(m.resetDemo).toHaveBeenCalledTimes(1)
  })

  it("refuses anyone else without calling the database's reset", async () => {
    const m = await load("demo.alrahmahcomplex.or.tz")
    m.requirePermission.mockResolvedValue({ ok: false, error: "forbidden" })

    expect(await m.resetDemoNow()).toEqual({ ok: false })
    expect(m.resetDemo).not.toHaveBeenCalled()
  })

  it("says so when the database's reset fails", async () => {
    const m = await load("demo.alrahmahcomplex.or.tz")
    m.requirePermission.mockResolvedValue({ ok: true, data: null as never })
    m.resetDemo.mockResolvedValue({ ok: false, error: "failed" })

    expect(await m.resetDemoNow()).toEqual({ ok: false })
  })
})
