import { beforeEach, describe, expect, it, vi } from "vitest"

// Record a refund's Server Actions (#590, C4): the shape is checked before
// the database is asked, the permission is checked, and the database's
// refusals become plain sentences. The database is stubbed.

const db = vi.hoisted(() => ({ rpc: vi.fn(), allowed: { ok: true } as { ok: boolean } }))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({ rpc: db.rpc }) }))
vi.mock("@/lib/services/staff-auth", () => ({ requirePermission: vi.fn(async () => db.allowed) }))

import { previewRefundAction, recordRefundAction } from "@/app/staff/applicants/[id]/refund-actions"
import { refundRefusal } from "@/app/staff/applicants/[id]/refund-outcome"

const LEAD = "4a0f7a52-7d8c-4f5c-9a43-2f1f7f6b9b10"
const REQUEST = "0c5e8e0e-5d35-4a59-8f3b-7a9c1b3c2d11"
const INPUT = { amount: 200_000, refundedOn: "2026-12-01", note: "  Cash to the mother.  " }

function replies(reply: { data?: unknown; error?: unknown }) {
  db.rpc.mockImplementation(async () => ({ data: reply.data ?? null, error: reply.error ?? null }))
}

beforeEach(() => {
  db.rpc.mockReset()
  db.allowed = { ok: true }
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("previewRefundAction", () => {
  it("gives the database's review of the refund", async () => {
    replies({
      data: { amount: 200_000, refunded_on: "2026-12-01", total_paid: 200_000, total_paid_after: 0, priority: "Deposit", priority_after: null },
    })
    expect(await previewRefundAction(LEAD, INPUT)).toEqual({
      status: "preview",
      preview: { amount: 200_000, refundedOn: "2026-12-01", totalPaid: 200_000, totalPaidAfter: 0, priority: "Deposit", priorityAfter: null },
    })
    expect(db.rpc).toHaveBeenCalledWith("preview_school_fee_refund", { lead_id: LEAD, amount: 200_000, refunded_on: "2026-12-01" })
  })

  it("asks the database nothing for an amount that isn't a number or a date that isn't a day", async () => {
    expect(await previewRefundAction(LEAD, { ...INPUT, amount: Number.NaN })).toEqual(refundRefusal("amount_not_positive", "checked"))
    expect(await previewRefundAction(LEAD, { ...INPUT, refundedOn: "" })).toEqual(refundRefusal("date_missing", "checked"))
    expect(await previewRefundAction("not-a-lead", INPUT)).toEqual(refundRefusal("not_found", "checked"))
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it("refuses staff who may not record payments without asking the database", async () => {
    db.allowed = { ok: false }
    expect(await previewRefundAction(LEAD, INPUT)).toEqual(refundRefusal("forbidden", "checked"))
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it("turns the database's refusals into plain words", async () => {
    replies({ error: { message: "over_total_paid", details: '{"total_paid": 200000}' } })
    expect(await previewRefundAction(LEAD, { ...INPUT, amount: 250_000 })).toEqual(refundRefusal("over_total_paid", "checked"))
    replies({ error: { message: "no_lost_seat" } })
    expect(await previewRefundAction(LEAD, INPUT)).toEqual(refundRefusal("no_lost_seat", "checked"))
    replies({ error: { message: "lead_closed" } })
    expect(await previewRefundAction(LEAD, INPUT)).toEqual(refundRefusal("lead_closed", "checked"))
    replies({ error: { message: "not_permitted" } })
    expect(await previewRefundAction(LEAD, INPUT)).toEqual(refundRefusal("forbidden", "checked"))
    replies({ error: { message: "boom" } })
    expect(await previewRefundAction(LEAD, INPUT)).toEqual(refundRefusal("unavailable", "checked"))
  })
})

describe("recordRefundAction", () => {
  it("records the refund with the note trimmed and the request id the sheet keeps", async () => {
    replies({ data: { refund_id: "r1", total_paid: 0, priority: null, status: "Declined" } })
    expect(await recordRefundAction(LEAD, INPUT, REQUEST)).toEqual({ status: "recorded" })
    expect(db.rpc).toHaveBeenCalledWith("record_school_fee_refund", {
      lead_id: LEAD,
      amount: 200_000,
      refunded_on: "2026-12-01",
      note: "Cash to the mother.",
      request_id: REQUEST,
    })
  })

  it("sends no note for a blank one", async () => {
    replies({ data: { refund_id: "r1", total_paid: 0 } })
    await recordRefundAction(LEAD, { ...INPUT, note: "   " }, REQUEST)
    expect(db.rpc).toHaveBeenCalledWith("record_school_fee_refund", expect.objectContaining({ note: null }))
  })

  it("refuses staff who may not record payments without asking the database", async () => {
    db.allowed = { ok: false }
    expect(await recordRefundAction(LEAD, INPUT, REQUEST)).toEqual(refundRefusal("forbidden", "recorded"))
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it("records nothing without a request id", async () => {
    expect(await recordRefundAction(LEAD, INPUT, "again")).toEqual(refundRefusal("unavailable", "recorded"))
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it("turns the database's refusals into plain words", async () => {
    replies({ error: { message: "request_reused" } })
    expect(await recordRefundAction(LEAD, INPUT, REQUEST)).toEqual(refundRefusal("request_reused", "recorded"))
    replies({ error: { message: "date_in_future" } })
    expect(await recordRefundAction(LEAD, INPUT, REQUEST)).toEqual(refundRefusal("date_in_future", "recorded"))
    replies({ error: { message: "boom" } })
    expect(await recordRefundAction(LEAD, INPUT, REQUEST)).toEqual(refundRefusal("unavailable", "recorded"))
  })
})
