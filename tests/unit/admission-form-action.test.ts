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
import { currentAdmissionYear } from "@/lib/school-calendar"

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
  it("runs the rate limit, then Turnstile, then the service, and confirms with the number", async () => {
    const state = await send(posted())

    expect(calls.order).toEqual(["rate-limit", "turnstile", "service"])
    expect(state).toEqual({
      status: "confirmed",
      children: [{ fullName: "Zawadi Fixture", admissionNumber: "ADMSN-40719" }],
      smsTo: "0700 000 900",
    })
    // Per family on a shared connection: the parent's normalised phone, which
    // lib/rate-limit.ts hashes into the key.
    expect(stubs.limit).toHaveBeenCalledWith(expect.objectContaining({ key: "admission", subject: "+255700000900" }))
    expect(stubs.turnstile).toHaveBeenCalledWith({
      token: "token-from-widget",
      action: "admission",
      remoteIp: "203.0.113.7",
      hostname: "alrahmah.example",
    })
    expect(stubs.save).toHaveBeenCalledWith(
      { secret: "client" },
      {
        submissionKey: KEY,
        parent: { fullName: "AMINA HASSANI FIXTURE", nameParts: PARENT, relationship: "Mother", phone: "0700 000 900" },
        children: [
          {
            fullName: "ZAWADI JUMA FIXTURE",
            nameParts: { firstName: "Zawadi", ...FATHER },
            lastNameFrom: "father_last",
            gender: "Boy",
            className: "STD 2",
            enrollmentYear: thisYear,
            dayOrBoarding: "Day",
          },
        ],
      },
    )
  })

  it("texts the Admission Numbers to a Tanzanian mobile once the answer has gone, in the page's language", async () => {
    await send(posted())
    // Nothing goes before the answer.
    expect(stubs.sms).not.toHaveBeenCalled()
    expect(stubs.later).toHaveLength(1)
    await stubs.later[0]()
    expect(stubs.sms).toHaveBeenCalledWith({ secret: "client" }, "the sender", {
      submissionKey: KEY,
      phone: "0700 000 900",
      language: "en",
      parentName: "AMINA HASSANI FIXTURE",
      children: [{ fullName: "Zawadi Fixture", admissionNumber: "ADMSN-40719" }],
    })
  })

  it("sends no SMS to a phone that isn't a Tanzanian mobile, and the screen names none", async () => {
    const state = await send(posted({ parent: { ...PARENT, relationship: "Mother", phone: "+254 712 345 678" } }))
    expect(state).toEqual({ status: "confirmed", children: [{ fullName: "Zawadi Fixture", admissionNumber: "ADMSN-40719" }] })
    expect(stubs.later).toHaveLength(0)
  })

  it("sends no SMS for a form the parent edited after it went through", async () => {
    stubs.save.mockResolvedValue({ ok: false, error: { kind: "already-sent", children: [], complete: true } })
    await send(posted())
    expect(stubs.later).toHaveLength(0)
  })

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

  it("validates after both checks and names the field, writing nothing", async () => {
    const state = await send(posted({ parent: { ...PARENT, lastName: "", relationship: "Mother", phone: "0700000900" } }))
    expect(state).toEqual({ status: "invalid", field: "contact_name", child: null, part: "contact_last_name" })
    expect(calls.order).toEqual(["rate-limit", "turnstile"])
  })

  it("refuses an enrollment year that is no longer on offer, on its child card", async () => {
    const children = [{ ...child("Z"), enrollmentYear: thisYear - 1 }]
    // With the server's years, so the cached page can offer them in place.
    const years = [thisYear, thisYear + 1]
    expect(await send(posted({ children }))).toEqual({
      status: "invalid",
      field: "enrollment_year",
      child: 0,
      calendar: { years, defaultYear: currentAdmissionYear() },
    })
    expect(stubs.save).not.toHaveBeenCalled()
  })

  it("refuses a ninth child and the same child twice before saving anything", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => child(`Pupil ${i + 1}`))
    expect(await send(posted({ children: nine }))).toEqual({ status: "invalid", field: "children", child: null })

    const twice = [child("Zawadi"), child("Baraka"), child(" zawadi ")]
    expect(await send(posted({ children: twice }))).toEqual({ status: "invalid", field: "duplicate_child", child: 2 })
    expect(stubs.save).not.toHaveBeenCalled()
  })

  it("sends eight children in form order and confirms every one", async () => {
    const eight = Array.from({ length: 8 }, (_, i) => child(`Pupil${i + 1}`))
    const numbers = eight.map((c, i) => ({ fullName: `${c.firstName.toUpperCase()} JUMA FIXTURE`, admissionNumber: `ADMSN-4072${i}` }))
    stubs.save.mockResolvedValue({ ok: true, data: numbers })

    expect(await send(posted({ children: eight }))).toEqual({ status: "confirmed", children: numbers, smsTo: "0700 000 900" })
    expect(stubs.save.mock.calls[0][1].children.map((c: { fullName: string }) => c.fullName)).toEqual(numbers.map((n) => n.fullName))
  })

  it("passes on the database refusing the same child twice, on its card", async () => {
    stubs.save.mockResolvedValue({ ok: false, error: { kind: "invalid", field: "duplicate_child", child: 1 } })
    expect(await send(posted())).toEqual({ status: "invalid", field: "duplicate_child", child: 1 })
  })

  it("passes on a phone the database couldn't read", async () => {
    stubs.save.mockResolvedValue({ ok: false, error: { kind: "invalid", field: "phone", child: null } })
    expect(await send(posted())).toEqual({ status: "invalid", field: "phone", child: null })
  })

  it("passes on the earlier send's children when the form was edited after it went through", async () => {
    const children = [{ fullName: "Zawadi Fixture", admissionNumber: "26-0001" }]
    stubs.save.mockResolvedValue({ ok: false, error: { kind: "already-sent", children, complete: true } })
    expect(await send(posted())).toEqual({ status: "already-sent", children, complete: true })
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

  it.each([
    [{ state: "pending", amount: 50000 }, { status: "pending", amount: 50000 }],
    [{ state: "unknown", amount: 50000 }, { status: "unknown", amount: 50000 }],
    // A switched-off agent's code gives no discount, with its own note.
    [{ state: "switched_off", amount: 50000 }, { status: "switched_off", amount: 50000 }],
    // A code of its own amount: the fee it leaves is all the form needs.
    [{ state: "approved", amount: 25000 }, { status: "approved", amount: 25000 }],
  ])("passes on the estimate %j", async (data, answer) => {
    stubs.estimate.mockResolvedValue({ ok: true, data })
    expect(await checkDiscountCode("ZNM-401")).toEqual(answer)
  })

  it("looks up a value that isn't a code as no code", async () => {
    stubs.estimate.mockResolvedValue({ ok: true, data: { state: "unknown", amount: 50000 } })
    expect(await checkDiscountCode("kodi ya €")).toEqual({ status: "unknown", amount: 50000 })
    expect(stubs.estimate).toHaveBeenCalledWith({ secret: "client" }, "")
  })

  it("stops at the rate limit before reading anything", async () => {
    stubs.limit.mockResolvedValue("limited")
    expect(await checkDiscountCode("BJN-402")).toEqual({ status: "rate-limited" })
    expect(stubs.estimate).not.toHaveBeenCalled()
  })

  it("answers unavailable, never a raw error", async () => {
    stubs.estimate.mockResolvedValue({ ok: false, error: "unavailable" })
    expect(await checkDiscountCode("BJN-402")).toEqual({ status: "unavailable" })

    stubs.estimate.mockRejectedValue(new Error("connection reset by peer"))
    expect(await checkDiscountCode("BJN-402")).toEqual({ status: "unavailable" })

    stubs.client.mockReturnValue(null)
    expect(await checkDiscountCode("BJN-402")).toEqual({ status: "unavailable" })
  })
})
