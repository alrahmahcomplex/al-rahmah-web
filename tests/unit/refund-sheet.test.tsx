import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ preview: vi.fn(), record: vi.fn() }))
vi.mock("@/app/staff/applicants/[id]/refund-actions", () => ({
  previewRefundAction: actions.preview,
  recordRefundAction: actions.record,
}))

import { refundRefusal } from "@/app/staff/applicants/[id]/refund-outcome"
import { RecordRefund } from "@/app/staff/applicants/[id]/refund-sheet"

// Record a refund's sheet (#590, C4), with the Server Actions stubbed. A
// Confirm whose answer is lost, or comes back "unavailable", may have
// recorded the refund: the sheet stays on the review, and Confirm again sends
// the same request id, so the database hands back the refund instead of
// recording a second one. Every name is made up.

const CHILD = { leadId: "lead-1", studentName: "RAJABU SAIDI KOMBO", admissionNumber: "ADMSN-62215", totalPaid: 200_000 }
const PREVIEW = { amount: 200_000, refundedOn: "2026-12-01", totalPaid: 200_000, totalPaidAfter: 0, priority: "Deposit", priorityAfter: null }

beforeEach(() => {
  // The sheet starts at the later of the day it was rendered and today in
  // Tanzania: noon there on 1 Dec 2026. Only the clock is frozen, so
  // userEvent's own timers still run.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"))
  actions.preview.mockReset()
  actions.record.mockReset()
  actions.preview.mockResolvedValue({ status: "preview", preview: PREVIEW })
})

afterEach(() => {
  vi.useRealTimers()
})

async function reviewed() {
  const user = userEvent.setup()
  render(<RecordRefund child={CHILD} today="2026-12-01" />)
  await user.click(screen.getByRole("button", { name: "Record a refund" }))
  const sheet = await screen.findByRole("dialog", { name: "Record a refund" })
  await user.click(within(sheet).getByRole("button", { name: "Review the refund" }))
  await within(sheet).findByRole("region", { name: "Review the refund" })
  await within(sheet).findByRole("button", { name: "Confirm the refund" })
  return { user, sheet }
}

describe("Record a refund", () => {
  it("sends the same request id when Confirm is pressed again after an unavailable answer", async () => {
    actions.record.mockResolvedValueOnce(refundRefusal("unavailable", "recorded")).mockResolvedValueOnce({ status: "recorded" })
    const { user, sheet } = await reviewed()

    await user.click(within(sheet).getByRole("button", { name: "Confirm the refund" }))
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("press Confirm the refund again; it won't be recorded twice.")
    // Still on the review.
    await user.click(await within(sheet).findByRole("button", { name: "Confirm the refund" }))

    await waitFor(() => expect(actions.record).toHaveBeenCalledTimes(2))
    const [first, second] = actions.record.mock.calls
    expect(first[0]).toBe("lead-1")
    expect(first[1]).toEqual({ amount: 200_000, refundedOn: "2026-12-01", note: null })
    expect(second[2]).toBe(first[2])
  })

  it("sends the same request id after a lost answer, even through Change and a second review", async () => {
    actions.record.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ status: "recorded" })
    const { user, sheet } = await reviewed()

    await user.click(within(sheet).getByRole("button", { name: "Confirm the refund" }))
    await within(sheet).findByRole("alert")
    await user.click(await within(sheet).findByRole("button", { name: "Change" }))
    // The review's alert goes with it.
    expect(within(sheet).queryByRole("alert")).toBeNull()
    await user.click(within(sheet).getByRole("button", { name: "Review the refund" }))
    await user.click(await within(sheet).findByRole("button", { name: "Confirm the refund" }))

    await waitFor(() => expect(actions.record).toHaveBeenCalledTimes(2))
    expect(actions.record.mock.calls[1][2]).toBe(actions.record.mock.calls[0][2])
  })

  it("sends a new request id for a refund with other details", async () => {
    actions.record.mockResolvedValueOnce(refundRefusal("unavailable", "recorded")).mockResolvedValueOnce({ status: "recorded" })
    const { user, sheet } = await reviewed()

    await user.click(within(sheet).getByRole("button", { name: "Confirm the refund" }))
    await within(sheet).findByRole("alert")
    await user.click(await within(sheet).findByRole("button", { name: "Change" }))
    await user.clear(within(sheet).getByLabelText("Amount (TZS)"))
    await user.type(within(sheet).getByLabelText("Amount (TZS)"), "100,000")
    actions.preview.mockResolvedValueOnce({ status: "preview", preview: { ...PREVIEW, amount: 100_000, totalPaidAfter: 100_000 } })
    await user.click(within(sheet).getByRole("button", { name: "Review the refund" }))
    await user.click(await within(sheet).findByRole("button", { name: "Confirm the refund" }))

    await waitFor(() => expect(actions.record).toHaveBeenCalledTimes(2))
    expect(actions.record.mock.calls[1][1]).toMatchObject({ amount: 100_000 })
    expect(actions.record.mock.calls[1][2]).not.toBe(actions.record.mock.calls[0][2])
  })

  it("goes back to the form for a refusal that recorded nothing", async () => {
    actions.record.mockResolvedValueOnce(refundRefusal("over_total_paid", "recorded"))
    const { user, sheet } = await reviewed()

    await user.click(within(sheet).getByRole("button", { name: "Confirm the refund" }))
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("A refund can't be more than what the family paid.")
    expect(within(sheet).getByLabelText("Amount (TZS)")).toHaveAttribute("aria-invalid", "true")
  })
})
