import { beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => ({ order: [] as string[] }))
const stubs = vi.hoisted(() => ({
  limit: vi.fn(),
  turnstile: vi.fn(),
  save: vi.fn(),
  estimate: vi.fn(),
  client: vi.fn(),
  sms: vi.fn(),
  later: [] as (() => Promise<void>)[],
}))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7", host: "alrahmah.example" }),
}))
vi.mock("@/lib/rate-limit", () => ({
  checkPublicFormLimit: (input: unknown) => {
    calls.order.push("rate-limit")
    return stubs.limit(input)
  },
}))
vi.mock("@/lib/turnstile", () => ({
  verifyTurnstile: (input: unknown) => {
    calls.order.push("turnstile")
    return stubs.turnstile(input)
  },
}))
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => stubs.later.push(task) }))
vi.mock("@/lib/language", () => ({ getLanguage: async () => "en" }))
vi.mock("@/lib/services/sms", () => ({ smsSender: () => "the sender" }))
vi.mock("@/lib/services/admission-sms", async (original) => ({
  ...(await original<typeof import("@/lib/services/admission-sms")>()),
  sendAdmissionSms: (...args: unknown[]) => stubs.sms(...args),
}))
vi.mock("@/utils/supabase/public-form", () => ({ publicFormClient: () => stubs.client() }))
vi.mock("@/lib/services/admission-form", () => ({
  submitAdmissionForm: (...args: unknown[]) => {
    calls.order.push("service")
    return stubs.save(...args)
  },
}))

vi.mock("@/lib/services/referral", () => ({
  estimateFormDiscountCode: (...args: unknown[]) => {
    calls.order.push("estimate")
    return stubs.estimate(...args)
  },
}))

import { checkDiscountCode, submitAdmissionForm } from "@/app/apply/actions"
import { admissionYears } from "@/lib/admission-form"

const [thisYear] = admissionYears()
const KEY = "3f2b7c1e-8d4a-4b6f-9a0e-1c2d3e4f5a6b"

const PARENT = { firstName: "Amina", middleName: "Hassani", lastName: "Fixture" }
const FATHER = { fatherFirst: "Juma", fatherMiddle: "Ali", fatherLast: "Fixture" }
const child = (firstName: string) => ({ firstName, ...FATHER, gender: "Boy", className: "STD 2", enrollmentYear: thisYear, dayOrBoarding: "Day" })

function posted(overrides: Record<string, unknown> = {}) {
  const data = new FormData()
  data.set("cf-turnstile-response", "token-from-widget")
  data.set(
    "form",
    JSON.stringify({
      submissionKey: KEY,
      parent: { ...PARENT, relationship: "Mother", phone: "0700 000 900" },
      children: [child("Zawadi")],
      ...overrides,
    }),
  )
  return data
}

const send = (data: FormData) => submitAdmissionForm({ status: "idle" }, data)

beforeEach(() => {
  calls.order = []
  stubs.limit.mockReset().mockResolvedValue("allowed")
  stubs.turnstile.mockReset().mockResolvedValue({ ok: true, data: null })
  stubs.client.mockReset().mockReturnValue({ secret: "client" })
  stubs.save.mockReset().mockResolvedValue({ ok: true, data: [{ fullName: "Zawadi Fixture", admissionNumber: "ADMSN-40719" }] })
  stubs.sms.mockReset().mockResolvedValue({ ok: true, data: { sendId: "send-1" } })
  stubs.later.length = 0
})

describe("sending the Admission form", () => {
  it("stops at the rate limit, before Turnstile, writing nothing", async () => {
    stubs.limit.mockResolvedValue("limited")
    expect(await send(posted())).toEqual({ status: "rate-limited" })
    expect(calls.order).toEqual(["rate-limit"])
  })

  it.each(["missing", "failed", "unavailable"])("refuses as check-failed when Turnstile says %s, writing nothing", async (error) => {
    stubs.turnstile.mockResolvedValue({ ok: false, error })
    expect(await send(posted())).toEqual({ status: "check-failed" })
    expect(calls.order).toEqual(["rate-limit", "turnstile"])
  })

  it("answers unavailable, never a raw error, when saving fails or the secret key is missing", async () => {
    stubs.save.mockResolvedValue({ ok: false, error: { kind: "unavailable" } })
    expect(await send(posted())).toEqual({ status: "unavailable" })

    stubs.save.mockRejectedValue(new Error("connection reset by peer"))
    expect(await send(posted())).toEqual({ status: "unavailable" })

    stubs.client.mockReturnValue(null)
    expect(await send(posted())).toEqual({ status: "unavailable" })
  })
})

describe("checking a Discount code", () => {
  beforeEach(() => {
    stubs.estimate.mockReset().mockResolvedValue({ ok: true, data: { state: "approved", amount: 40000 } })
  })

  it("runs the rate limit with its own key, then the estimate alone, with no security check", async () => {
    expect(await checkDiscountCode(" bjn -402 ")).toEqual({ status: "approved", amount: 40000 })
    expect(calls.order).toEqual(["rate-limit", "estimate"])
    // IP only: a code in the key would let one IP try every code.
    expect(stubs.limit).toHaveBeenCalledWith(expect.objectContaining({ key: "code-check" }))
    expect(stubs.limit.mock.calls[0][0]).not.toHaveProperty("subject")
    expect(stubs.estimate).toHaveBeenCalledWith({ secret: "client" }, "BJN-402")
    expect(stubs.turnstile).not.toHaveBeenCalled()
  })

  it("stops at the rate limit before reading anything", async () => {
    stubs.limit.mockResolvedValue("limited")
    expect(await checkDiscountCode("BJN-402")).toEqual({ status: "rate-limited" })
    expect(stubs.estimate).not.toHaveBeenCalled()
  })
})
