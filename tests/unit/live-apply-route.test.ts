import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const publicFormClient = vi.fn()
const getAdmissionApplicationCount = vi.fn()
const getInterviewDiscount = vi.fn()
const getInterviewDiscountRange = vi.fn()

vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/public-form", () => ({ publicFormClient: () => publicFormClient() }))
vi.mock("@/lib/services/admission-applications", () => ({
  getAdmissionApplicationCount: (client: unknown) => getAdmissionApplicationCount(client),
}))
vi.mock("@/lib/services/referral", () => ({
  getInterviewDiscount: (client: unknown) => getInterviewDiscount(client),
  getInterviewDiscountRange: (client: unknown) => getInterviewDiscountRange(client),
}))

const NONE = { applications: null, discount: null, lowest: null, highest: null }

import { GET } from "@/app/api/apply/live/route"

const client = { secret: true }

async function answer() {
  const response = await GET()
  return { response, body: await response.json() }
}

describe("GET /api/apply/live", () => {
  beforeEach(() => {
    publicFormClient.mockReturnValue(client)
    getAdmissionApplicationCount.mockResolvedValue({ ok: true, data: 1284 })
    getInterviewDiscount.mockResolvedValue({ ok: true, data: 10000 })
    getInterviewDiscountRange.mockResolvedValue({ ok: true, data: { lowest: 10000, highest: 20000 } })
  })

  afterEach(() => {
    vi.resetAllMocks()
    vi.restoreAllMocks()
  })

  it("returns the raw count, the discount and the range of savings, read with the secret-key client", async () => {
    const { response, body } = await answer()
    expect(response.status).toBe(200)
    expect(body).toEqual({ applications: 1284, discount: 10000, lowest: 10000, highest: 20000 })
    expect(getAdmissionApplicationCount).toHaveBeenCalledWith(client)
    expect(getInterviewDiscount).toHaveBeenCalledWith(client)
    expect(getInterviewDiscountRange).toHaveBeenCalledWith(client)
  })

  it("answers nulls when the secret key is missing, without reading anything", async () => {
    publicFormClient.mockReturnValue(null)
    const { response, body } = await answer()
    expect(response.status).toBe(200)
    expect(body).toEqual(NONE)
    expect(getAdmissionApplicationCount).not.toHaveBeenCalled()
    expect(getInterviewDiscount).not.toHaveBeenCalled()
    expect(getInterviewDiscountRange).not.toHaveBeenCalled()
  })

  it("answers null for a figure whose read fails, and keeps the other", async () => {
    getAdmissionApplicationCount.mockResolvedValue({ ok: false, error: "unavailable" })
    expect((await answer()).body).toEqual({ applications: null, discount: 10000, lowest: 10000, highest: 20000 })

    getAdmissionApplicationCount.mockResolvedValue({ ok: true, data: 300 })
    getInterviewDiscount.mockRejectedValue(new Error("network"))
    expect((await answer()).body).toEqual({ applications: 300, discount: null, lowest: 10000, highest: 20000 })

    getInterviewDiscount.mockResolvedValue({ ok: true, data: 10000 })
    getInterviewDiscountRange.mockResolvedValue({ ok: false, error: "unavailable" })
    expect((await answer()).body).toEqual({ applications: 300, discount: 10000, lowest: null, highest: null })
  })
})
