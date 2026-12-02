import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { sendResultSms } from "@/lib/services/result-sms"
import type { SmsSender } from "@/lib/services/sms"

// Sending a result by SMS through Beem (decision 3 A): the staff session
// reserves it with the values the message was built from, Beem sends it, and
// the secret key records how it went.

const STATE = {
  interview_id: "interview-1",
  blocked: null,
  amount_owed: null,
  can_send: true,
  channel: "sms",
  direct_phone: "+255712345678",
  result: "Passed",
  score: "81.0",
  parent_name: "MWANAISHA ALI HASSAN",
  student_name: "ZUHURA SALIM MRISHO",
  admission_number: "ADMSN-90142",
  class_name: "STD 3",
  enrollment_year: 2027,
}

const RESERVED = { outcome: "reserved", send_id: "send-1", phone: "+255712345678", daily_budget: 500, left_today: 300 }

function staffClient(state: object, reserve: { data?: unknown; error?: { message: string; code?: string } | null }) {
  return {
    rpc: vi.fn(async (name: string) => {
      if (name === "result_release_state") return { data: state, error: null }
      if (name === "reserve_result_sms") return { data: reserve.data ?? null, error: reserve.error ?? null }
      throw new Error(`unexpected ${name}`)
    }),
  }
}

function secretClient() {
  return { rpc: vi.fn(async () => ({ data: null, error: null })) }
}

const ARGS = {
  leadId: "lead-1",
  interviewId: "interview-1",
  seenReleases: 0,
  shown: { result: "Passed" as const, score: 81 },
  officePhone: "+255 700 000 000",
}

describe("sendResultSms", () => {
  it("reserves with the result, score and parts the message was built from, sends it and records it", async () => {
    const staff = staffClient(STATE, { data: RESERVED })
    const secret = secretClient()
    const send = vi.fn<SmsSender>(async () => ({ ok: true, data: { requestId: "beem-1" } }))

    const answer = await sendResultSms(staff as never, secret as never, send, ARGS)

    expect(answer).toEqual({ ok: true, data: { phone: "+255712345678" } })
    expect(staff.rpc).toHaveBeenCalledWith("reserve_result_sms", {
      interview_id: "interview-1",
      parts: 2,
      expected_result: "Passed",
      expected_score: 81,
      seen_releases: 0,
      expected_phone: null,
    })
    const [to, message] = send.mock.calls[0]
    expect(to).toBe("255712345678")
    expect(message).toMatch(/^Assalaam Alaykum MWANAISHA ALI HASSAN\. Hongera! ZUHURA SALIM MRISHO amefaulu/)
    expect(secret.rpc).toHaveBeenCalledWith("record_sms", {
      send_id: "send-1",
      result: "sent",
      provider_request_id: "beem-1",
      error_code: null,
    })
  })

  it("passes a null page count through, for sending many", async () => {
    const staff = staffClient(STATE, { data: RESERVED })
    const send = vi.fn<SmsSender>(async () => ({ ok: true, data: { requestId: "beem-1" } }))
    await sendResultSms(staff as never, secretClient() as never, send, { ...ARGS, seenReleases: null })
    expect(staff.rpc).toHaveBeenCalledWith("reserve_result_sms", expect.objectContaining({ seen_releases: null }))
  })

  it("records a send Beem didn't take, and answers not sent", async () => {
    const secret = secretClient()
    const send = vi.fn<SmsSender>(async () => ({ ok: false, error: "beem_timeout" }))
    const answer = await sendResultSms(staffClient(STATE, { data: RESERVED }) as never, secret as never, send, ARGS)
    expect(answer).toEqual({ ok: false, error: { code: "not_sent" } })
    expect(secret.rpc).toHaveBeenCalledWith("record_sms", {
      send_id: "send-1",
      result: "provider_error",
      provider_request_id: null,
      error_code: "beem_timeout",
    })
  })

  it("answers the day's budget when it is used up, and sends nothing", async () => {
    const send = vi.fn<SmsSender>()
    const answer = await sendResultSms(
      staffClient(STATE, { data: { outcome: "budget_reached", daily_budget: 500 } }) as never,
      secretClient() as never,
      send,
      ARGS,
    )
    expect(answer).toEqual({ ok: false, error: { code: "budget_reached", dailyBudget: 500 } })
    expect(send).not.toHaveBeenCalled()
  })

  it.each(["changed", "phone_changed", "sent_meanwhile", "sending_now", "no_sms_number", "already_sent", "not_paid"])(
    "passes the database's %s refusal on, and sends nothing",
    async (message) => {
      const send = vi.fn<SmsSender>()
      const answer = await sendResultSms(staffClient(STATE, { error: { message } }) as never, secretClient() as never, send, ARGS)
      expect(answer).toEqual({ ok: false, error: { code: message } })
      expect(send).not.toHaveBeenCalled()
    },
  )

  it("refuses a page whose interview is no longer the current one, before reserving", async () => {
    const staff = staffClient(STATE, { data: RESERVED })
    const answer = await sendResultSms(staff as never, secretClient() as never, vi.fn(), { ...ARGS, interviewId: "interview-0" })
    expect(answer).toEqual({ ok: false, error: { code: "not_current" } })
    expect(staff.rpc).not.toHaveBeenCalledWith("reserve_result_sms", expect.anything())
  })

  it("sends nothing when the SMS or result differs from what the page showed", async () => {
    for (const shown of [{ text: "Assalaam Alaykum MWANAISHA ALI HASSAN. An older text.", phone: "+255712345678" }, { result: "Passed" as const, score: 70 }, { result: "Failed" as const, score: 81 }]) {
      const staff = staffClient(STATE, { data: RESERVED })
      const send = vi.fn<SmsSender>()
      expect(await sendResultSms(staff as never, secretClient() as never, send, { ...ARGS, shown })).toEqual({ ok: false, error: { code: "changed" } })
      expect(staff.rpc).not.toHaveBeenCalledWith("reserve_result_sms", expect.anything())
      expect(send).not.toHaveBeenCalled()
    }
  })

  it("sends the SMS the page showed, word for word", async () => {
    const first = vi.fn<SmsSender>(async () => ({ ok: true, data: { requestId: "beem-1" } }))
    await sendResultSms(staffClient(STATE, { data: RESERVED }) as never, secretClient() as never, first, ARGS)
    const text = first.mock.calls[0][1]
    const again = vi.fn<SmsSender>(async () => ({ ok: true, data: { requestId: "beem-2" } }))
    const staff = staffClient(STATE, { data: RESERVED })
    const answer = await sendResultSms(staff as never, secretClient() as never, again, { ...ARGS, shown: { text, phone: "+255712345678" } })
    expect(answer.ok).toBe(true)
    expect(again.mock.calls[0][1]).toBe(text)
    // The database checks the phone the page showed again, under its lock.
    expect(staff.rpc).toHaveBeenCalledWith("reserve_result_sms", expect.objectContaining({ expected_phone: "+255712345678" }))
  })

  it("sends nothing when the phone changed since the page showed it", async () => {
    const first = vi.fn<SmsSender>(async () => ({ ok: true, data: { requestId: "beem-1" } }))
    await sendResultSms(staffClient(STATE, { data: RESERVED }) as never, secretClient() as never, first, ARGS)
    const text = first.mock.calls[0][1]
    const staff = staffClient(STATE, { data: RESERVED })
    const send = vi.fn<SmsSender>()
    const answer = await sendResultSms(staff as never, secretClient() as never, send, { ...ARGS, shown: { text, phone: "+255787000111" } })
    expect(answer).toEqual({ ok: false, error: { code: "phone_changed" } })
    expect(staff.rpc).not.toHaveBeenCalledWith("reserve_result_sms", expect.anything())
    expect(send).not.toHaveBeenCalled()
  })

  it("says why a blocked result can't go, before reserving", async () => {
    const staff = staffClient({ ...STATE, blocked: "not_paid" }, { data: RESERVED })
    const answer = await sendResultSms(staff as never, secretClient() as never, vi.fn(), ARGS)
    expect(answer).toEqual({ ok: false, error: { code: "not_paid" } })
    expect(staff.rpc).toHaveBeenCalledTimes(1)
  })

  it("refuses names that make the SMS longer than 4 SMS", async () => {
    const long = "A".repeat(300)
    const staff = staffClient({ ...STATE, parent_name: long, student_name: long }, { data: RESERVED })
    const answer = await sendResultSms(staff as never, secretClient() as never, vi.fn(), ARGS)
    expect(answer).toEqual({ ok: false, error: { code: "too_long" } })
    expect(staff.rpc).toHaveBeenCalledTimes(1)
  })
})
