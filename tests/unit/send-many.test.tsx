import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ send: vi.fn(), budget: vi.fn(), refresh: vi.fn() }))
vi.mock("@/app/staff/interviews/send-results-actions", () => ({
  sendResultFromList: stubs.send,
  readResultSmsBudget: stubs.budget,
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: stubs.refresh }) }))

import { Table } from "@/components/kit"
import type { BoardRow } from "@/app/staff/interviews/board"
import { useSendMany } from "@/app/staff/interviews/send-many"

// Sending many results by SMS from the Interviews list, with the server actions stubbed.

function row(n: number, over: Partial<BoardRow> = {}): BoardRow {
  return {
    id: `interview-${n}`,
    leadId: `lead-${n}`,
    serialNumber: n,
    admissionNumber: `ADMSN-0000${n}`,
    studentName: `STUDENT ${n}`,
    className: "FORM 1",
    dayOrBoarding: "Day",
    registeredOn: "2026-11-30",
    result: "Passed",
    score: 80,
    feeStatus: "Paid",
    sentOn: null,
    readyToSend: true,
    closed: null,
    ...over,
  }
}

function Board({ rows }: { rows: BoardRow[] }) {
  const many = useSendMany(rows)
  return (
    <>
      {many.bar}
      <Table
        label="Interviews"
        rows={rows}
        rowKey={(each) => each.id}
        pick={many.pick}
        columns={[
          { header: "Student", cell: (each) => each.studentName },
          { header: "Result sent", cell: (each) => many.sentCell(each) },
        ]}
      />
      {many.sheet}
    </>
  )
}

const tick = (name: string) => userEvent.click(screen.getByRole("checkbox", { name: `Select ${name}` }))

beforeEach(() => {
  stubs.send.mockReset()
  stubs.budget.mockReset()
  stubs.refresh.mockReset()
  stubs.budget.mockResolvedValue({ dailyBudget: 500, leftToday: 400 })
})

describe("sending many results", () => {
  it("offers a box only on results ready to send, and hints until one is ticked", () => {
    render(<Board rows={[row(1), row(2, { readyToSend: false })]} />)
    expect(screen.getByText("Tick results that are ready to send them by SMS together.")).toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Select STUDENT 2" })).toBeNull()
  })

  it("counts what is ticked and confirms with the results and today's SMS", async () => {
    render(<Board rows={[row(1), row(2, { result: "Failed" })]} />)
    await tick("STUDENT 1")
    await tick("STUDENT 2")
    expect(screen.getByText(/about 4 SMS/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Send 2 results by SMS" }))
    const sheet = await screen.findByRole("dialog", { name: "Send 2 results by SMS?" })
    expect(sheet).toHaveTextContent("1 Passed, 0 Conditional, 1 Failed")
    expect(sheet).toHaveTextContent("400 of today's 500 are left.")
  })

  it("sends one at a time, says how it went, and keeps the one that didn't go ticked", async () => {
    stubs.send.mockResolvedValueOnce({ status: "sent" }).mockResolvedValueOnce({ status: "not_sent" })
    render(<Board rows={[row(1), row(2)]} />)
    await tick("STUDENT 1")
    await tick("STUDENT 2")
    await userEvent.click(screen.getByRole("button", { name: "Send 2 results by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 2 results" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("1 sent by SMS. 1 didn't go and stays ticked to try again.")
    expect(stubs.send.mock.calls).toEqual([
      ["lead-1", "interview-1", { result: "Passed", score: 80 }],
      ["lead-2", "interview-2", { result: "Passed", score: 80 }],
    ])
    expect(within(screen.getByRole("row", { name: /STUDENT 1/ })).getByText("Sent now")).toBeInTheDocument()
    expect(within(screen.getByRole("row", { name: /STUDENT 2/ })).getByText("Didn't go")).toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Select STUDENT 1" })).toBeNull()
    expect(screen.getByRole("checkbox", { name: "Select STUDENT 2" })).toBeChecked()
    expect(screen.getByRole("button", { name: "Try again for 1" })).toBeInTheDocument()
    expect(stubs.refresh).toHaveBeenCalledTimes(1)
  })

  it("unticks a result refused as changed or sent meanwhile, and leaves its row to say what is true", async () => {
    stubs.send.mockResolvedValueOnce({ status: "refused", reason: "moved" })
    render(<Board rows={[row(1, { sentOn: "2026-12-01" })]} />)
    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 1 result by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 1 result" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("0 sent by SMS. 1 didn't go: its result was changed or sent meanwhile.")
    expect(screen.queryByText("Didn't go")).toBeNull()
    expect(screen.getByRole("checkbox", { name: "Select STUDENT 1" })).not.toBeChecked()
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull()
  })

  it("says a result with no Tanzanian mobile on the record can't go by SMS, and to send it from the record", async () => {
    stubs.send.mockResolvedValueOnce({ status: "refused", reason: "cannot" })
    render(<Board rows={[row(1)]} />)
    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 1 result by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 1 result" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("1 can't go by SMS: the phone on the record isn't a Tanzanian mobile")
    expect(screen.getByRole("alert")).toHaveTextContent("Send it from the student's record.")
    expect(within(screen.getByRole("row", { name: /STUDENT 1/ })).getByText("Didn't go")).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Select STUDENT 1" })).not.toBeChecked()
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull()
  })

  it("still confirms when today's SMS can't be read", async () => {
    stubs.budget.mockRejectedValue(new Error("offline"))
    render(<Board rows={[row(1)]} />)
    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 1 result by SMS" }))
    expect(await screen.findByRole("button", { name: "Send 1 result" })).toBeInTheDocument()
  })

  it("sends only what fits in today's SMS, and the rest stay ticked for tomorrow", async () => {
    stubs.budget.mockResolvedValue({ dailyBudget: 500, leftToday: 3 })
    stubs.send.mockResolvedValue({ status: "sent" })
    render(<Board rows={[row(1), row(2)]} />)
    await tick("STUDENT 1")
    await tick("STUDENT 2")
    await userEvent.click(screen.getByRole("button", { name: "Send 2 results by SMS" }))
    const sheet = await screen.findByRole("dialog")
    expect(sheet).toHaveTextContent("Only 1 fit in what's left today.")
    await userEvent.click(within(sheet).getByRole("button", { name: "Send 1 result" }))

    expect(await screen.findByRole("status")).toHaveTextContent("1 sent by SMS. 1 didn't fit in today's limit and stays ticked for tomorrow.")
    expect(stubs.send).toHaveBeenCalledTimes(1)
  })

  it("gives a refused one's place in today's SMS to the next ticked", async () => {
    stubs.budget.mockResolvedValue({ dailyBudget: 500, leftToday: 2 })
    stubs.send.mockResolvedValueOnce({ status: "refused", reason: "cannot" }).mockResolvedValueOnce({ status: "sent" })
    render(<Board rows={[row(1), row(2)]} />)
    await tick("STUDENT 1")
    await tick("STUDENT 2")
    await userEvent.click(screen.getByRole("button", { name: "Send 2 results by SMS" }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Send 1 result" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("1 sent by SMS. 1 can't go by SMS")
    expect(screen.getByRole("alert")).not.toHaveTextContent("didn't fit")
    expect(stubs.send).toHaveBeenCalledTimes(2)
  })

  it("lets a result corrected after it was sent be ticked again", async () => {
    stubs.send.mockResolvedValueOnce({ status: "sent" })
    const { rerender } = render(<Board rows={[row(1)]} />)
    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 1 result by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 1 result" }))
    expect(await screen.findByText("Sent now")).toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Select STUDENT 1" })).toBeNull()

    // The list read again after the score was corrected.
    rerender(<Board rows={[row(1, { score: 85 })]} />)
    expect(screen.queryByText("Sent now")).toBeNull()
    expect(screen.getByRole("checkbox", { name: "Select STUDENT 1" })).not.toBeChecked()
  })

  it("unticks a result corrected after it was ticked, and sends the new one only once ticked again", async () => {
    stubs.send.mockResolvedValue({ status: "sent" })
    const { rerender } = render(<Board rows={[row(1), row(2)]} />)
    await tick("STUDENT 1")
    await tick("STUDENT 2")

    // The list read again (a fee saved elsewhere) after STUDENT 1's score was corrected.
    rerender(<Board rows={[row(1, { score: 85 }), row(2)]} />)
    expect(screen.getByRole("checkbox", { name: "Select STUDENT 1" })).not.toBeChecked()
    expect(screen.getByRole("button", { name: "Send 1 result by SMS" })).toBeInTheDocument()

    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 2 results by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 2 results" }))
    await screen.findByRole("status")
    expect(stubs.send.mock.calls).toEqual([
      ["lead-1", "interview-1", { result: "Passed", score: 85 }],
      ["lead-2", "interview-2", { result: "Passed", score: 80 }],
    ])
  })

  it("shows a result's new sent date instead of Didn't go once it was sent from its record", async () => {
    stubs.send.mockResolvedValueOnce({ status: "not_sent" })
    const { rerender } = render(<Board rows={[row(1)]} />)
    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 1 result by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 1 result" }))
    expect(await screen.findByText("Didn't go")).toBeInTheDocument()

    // Sent from the student's record meanwhile; the list read again.
    rerender(<Board rows={[row(1, { sentOn: "2026-12-02", readyToSend: false })]} />)
    expect(screen.queryByText("Didn't go")).toBeNull()
  })

  it("offers no Send when today's SMS are used up", async () => {
    stubs.budget.mockResolvedValue({ dailyBudget: 500, leftToday: 0 })
    render(<Board rows={[row(1)]} />)
    await tick("STUDENT 1")
    await userEvent.click(screen.getByRole("button", { name: "Send 1 result by SMS" }))
    const sheet = await screen.findByRole("dialog")
    expect(sheet).toHaveTextContent("Today's 500 SMS are used up")
    expect(within(sheet).queryByRole("button", { name: /^Send/ })).toBeNull()
  })

  it("stops when the server says today's limit is reached, keeping the rest ticked", async () => {
    stubs.send.mockResolvedValueOnce({ status: "sent" }).mockResolvedValueOnce({ status: "limit" })
    render(<Board rows={[row(1), row(2), row(3)]} />)
    await tick("STUDENT 1")
    await tick("STUDENT 2")
    await tick("STUDENT 3")
    await userEvent.click(screen.getByRole("button", { name: "Send 3 results by SMS" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send 3 results" }))

    expect(await screen.findByRole("status")).toHaveTextContent("1 sent by SMS. 2 didn't fit in today's limit and stay ticked for tomorrow.")
    expect(stubs.send).toHaveBeenCalledTimes(2)
    expect(screen.queryByText("Waiting")).toBeNull()
    expect(screen.getByRole("checkbox", { name: "Select STUDENT 3" })).toBeChecked()
  })
})
