import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Home's Activity log card (prototype HVYEGfBB17CBXUgsa3Byps v2): it follows
// a fresh read from the server, moves back when the log shrinks under an open
// page, shows an empty day, and takes the three steps (#431, #432, #433).
// Which roles see the card at all is mayReadActivity.

const actions = vi.hoisted(() => ({
  loadActivityPage: vi.fn(),
  remindManager: vi.fn(),
  siblingProofDraft: vi.fn(),
  askForSiblingProof: vi.fn(),
  announceFee: vi.fn(),
}))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/app/staff/_home/activity-actions", () => actions)
// The kit's sheet stays on screen for its way out, which jsdom doesn't show.
// This stand-in always draws what it is given and says whether it is open.
vi.mock("@/components/kit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/kit")>()),
  toast,
  Sheet: ({ open, title, hint, foot, children }: { open: boolean; title: ReactNode; hint?: ReactNode; foot?: ReactNode; children: ReactNode }) => (
    <div data-testid="sheet" data-open={String(open)}>
      <h3>{title}</h3>
      <p>{hint}</p>
      {children}
      {foot}
    </div>
  ),
}))

import type { ActivityStep, ActivityView } from "@/app/staff/_home/activity"
import { mayReadActivity, type ActivityScreenPage } from "@/app/staff/_home/activity-data"
import { ActivityList } from "@/app/staff/_home/activity-list"

const load = actions.loadActivityPage
const TODAY = "2026-11-15"

const row = (who: string, extra: Partial<ActivityView> = {}): ActivityView => ({
  key: `call_back:${who}`,
  time: "Today",
  waiting: false,
  icon: "followups",
  task: "Call back",
  who,
  about: "father of AMANI",
  details: "Due today.",
  action: null,
  more: null,
  done: null,
  recordedBy: null,
  note: null,
  ...extra,
})

const page = (
  rows: (string | ActivityView)[],
  { total = rows.length, page: at = 1, day = TODAY }: { total?: number; page?: number; day?: string } = {},
): ActivityScreenPage => ({
  day,
  rows: rows.map((r) => (typeof r === "string" ? row(r) : r)),
  total,
  page: at,
  pageCount: Math.max(1, Math.ceil(total / 10)),
})

const rowFor = (who: string, task = "Call back") => screen.queryByRole("button", { name: new RegExp(`^${task}, ${who} ·`) })
const List = ({ first }: { first: ActivityScreenPage }) => <ActivityList first={first} today={TODAY} />

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset()
  toast.mockReset()
})

describe("the Activity log card", () => {
  it("names itself, picks today, and has no line under its title", () => {
    render(<List first={page(["FIRST"])} />)
    expect(screen.getByRole("region", { name: "Activity log" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Day shown: today" })).toBeInTheDocument()
    expect(screen.queryByText(/Press a row for the details/)).toBeNull()
  })

  it("shows the empty day with its illustration, and stays", () => {
    render(<List first={page([], { day: "2026-11-10" })} />)
    expect(screen.getByRole("region", { name: "Activity log" })).toHaveTextContent("Nothing on this day")
    expect(screen.getByText("No student activity on Tuesday 10 November.")).toBeInTheDocument()
  })

  it("says nothing yet on an empty today", () => {
    render(<List first={page([])} />)
    expect(screen.getByText("Nothing yet today")).toBeInTheDocument()
  })

  it("puts a line before the tasks still waiting from earlier days", () => {
    render(<List first={page(["TODAY'S", row("EARLIER", { key: "call_back:old", waiting: true, time: "6 Nov" })])} />)
    const line = screen.getByText("Still waiting from earlier days")
    expect(line.closest("li")).toHaveTextContent("EARLIER")
  })

  it("shows the new first page when Home reads the log again", () => {
    const view = render(<List first={page(["OLD CALLER"])} />)
    expect(rowFor("OLD CALLER")).not.toBeNull()
    view.rerender(<List first={page(["NEW CALLER"])} />)
    expect(rowFor("NEW CALLER")).not.toBeNull()
    expect(rowFor("OLD CALLER")).toBeNull()
  })

  it("keeps the fresh rows when a page asked for before the fresh read answers late", async () => {
    let answer: (value: unknown) => void = () => {}
    load.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const view = render(<List first={page(["FIRST"], { total: 11 })} />)
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    view.rerender(<List first={page(["FRESH"], { total: 11 })} />)
    answer({ status: "ok", page: page(["STALE PAGE TWO"], { total: 11, page: 2 }) })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(rowFor("FRESH")).not.toBeNull()
    expect(rowFor("STALE PAGE TWO")).toBeNull()
  })

  it("keeps the fresh rows when the late answer lands right after the fresh read commits, before effects run", async () => {
    let answer: (value: unknown) => void = () => {}
    load.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    const before = actEnvironment.IS_REACT_ACT_ENVIRONMENT
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    try {
      flushSync(() => root.render(<List first={page(["FIRST"], { total: 11 })} />))
      fireEvent.click(screen.getByRole("button", { name: "Next page" }))
      // A mutation observer runs as a microtask straight after React writes
      // the fresh rows, before its passive effects run in a later task: the
      // late answer lands in exactly that gap.
      const landed = new Promise<void>((resolve) => {
        const watch = new MutationObserver(() => {
          if (!host.textContent?.includes("FRESH")) return
          watch.disconnect()
          answer({ status: "ok", page: page(["STALE PAGE TWO"], { total: 11, page: 2 }) })
          resolve()
        })
        watch.observe(host, { childList: true, subtree: true, characterData: true })
      })
      root.render(<List first={page(["FRESH"], { total: 11 })} />)
      await landed
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(rowFor("FRESH")).not.toBeNull()
      expect(rowFor("STALE PAGE TWO")).toBeNull()
    } finally {
      root.unmount()
      host.remove()
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = before
    }
  })

  it("shows the page asked for last when two answers arrive out of order", async () => {
    let first: (value: unknown) => void = () => {}
    load.mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
    load.mockResolvedValueOnce({ status: "ok", page: page(["PAGE TWO"], { total: 21, page: 2 }) })
    render(<List first={page(["FIRST"], { total: 21 })} />)
    fireEvent.click(screen.getByRole("button", { name: /^3$/ }))
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    await waitFor(() => expect(rowFor("PAGE TWO")).not.toBeNull())
    first({ status: "ok", page: page(["PAGE THREE"], { total: 21, page: 3 }) })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(rowFor("PAGE TWO")).not.toBeNull()
    expect(rowFor("PAGE THREE")).toBeNull()
  })

  it("goes to the new last page of the same day when the log shrank under the page asked for", async () => {
    load.mockResolvedValueOnce({ status: "ok", page: page([], { total: 1, page: 2 }) })
    load.mockResolvedValueOnce({ status: "ok", page: page(["LAST LEFT"], { total: 1, page: 1 }) })
    render(<List first={page(["FIRST"], { total: 11 })} />)
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    await waitFor(() => expect(rowFor("LAST LEFT")).not.toBeNull())
    expect(load.mock.calls).toEqual([
      [TODAY, 2],
      [TODAY, 1],
    ])
  })

  it("keeps its rows and says so when every answer is past the end", async () => {
    // Answers that never settle: always a page past the end, whatever is asked.
    load.mockResolvedValue({ status: "ok", page: { day: TODAY, rows: [], total: 5, page: 2, pageCount: 1 } })
    render(<List first={page(["FIRST"], { total: 500 })} />)
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The Activity log could not be loaded. Try again in a moment.")
    expect(rowFor("FIRST")).not.toBeNull()
    // The first try and five more, then it stops.
    expect(load).toHaveBeenCalledTimes(6)
  })

  it("shows the empty day when nothing is left in the log, and stays", async () => {
    load.mockResolvedValueOnce({ status: "ok", page: page([], { total: 0, page: 2 }) })
    render(<List first={page(["FIRST"], { total: 11 })} />)
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    expect(await screen.findByText("Nothing yet today")).toBeInTheDocument()
    expect(screen.getByRole("region", { name: "Activity log" })).toBeInTheDocument()
  })

  it("says so when a page can't be read, and keeps the rows it has", async () => {
    load.mockResolvedValueOnce({ status: "refused", message: "The Activity log could not be loaded. Try again in a moment." })
    render(<List first={page(["FIRST"], { total: 11 })} />)
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The Activity log could not be loaded. Try again in a moment.")
    expect(rowFor("FIRST")).not.toBeNull()
  })
})

describe("the side sheet", () => {
  it("opens on a row, and keeps its words while it closes", () => {
    render(<List first={page(["FIRST"])} />)
    const sheet = screen.getByTestId("sheet")
    expect(sheet).toHaveAttribute("data-open", "false")
    fireEvent.click(rowFor("FIRST")!)
    expect(sheet).toHaveAttribute("data-open", "true")
    expect(sheet).toHaveTextContent("Today · FIRST · father of AMANI")
    expect(sheet).toHaveTextContent("Due today.")

    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(sheet).toHaveAttribute("data-open", "false")
    // On its way out it still holds the row it showed.
    expect(sheet).toHaveTextContent("Call back")
  })

  it("says a clock time with its date on an earlier day", () => {
    render(<List first={page([row("FIRST", { time: "08:05" })], { day: "2026-11-10" })} />)
    fireEvent.click(rowFor("FIRST")!)
    expect(screen.getByTestId("sheet")).toHaveTextContent("10 Nov 2026 08:05 · FIRST")
  })

  it("closes when Home reads the log again", () => {
    const view = render(<List first={page(["FIRST"])} />)
    fireEvent.click(rowFor("FIRST")!)
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "true")
    view.rerender(<List first={page(["FRESH"])} />)
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "false")
  })
})

const discountRow = (step: ActivityStep | null, extra: Partial<ActivityView> = {}) =>
  row("AMANI DAUDI PETRO", { key: "discount_request:r1", task: "Staff child discount request", about: "KG 2", icon: "discounts", action: step, ...extra })
const REQUEST = "00000000-0000-4000-8000-000000000001"

describe("#431 Remind the manager", () => {
  it("records the reminder, says so and reads the page again", async () => {
    actions.remindManager.mockResolvedValueOnce({ status: "done", done: { by: "Rehema Mussa", at: "2026-11-15T07:00:00Z" } })
    load.mockResolvedValueOnce({ status: "ok", page: page([discountRow(null, { done: "Reminded today" })]) })
    render(<List first={page([discountRow({ type: "remind", label: "Remind the manager", requestId: REQUEST })])} />)
    fireEvent.click(screen.getByRole("button", { name: "Remind the manager" }))
    await waitFor(() => expect(screen.getByText("Reminded today")).toBeInTheDocument())
    expect(actions.remindManager).toHaveBeenCalledWith(REQUEST)
    expect(toast).toHaveBeenCalledWith("The Manager will see your reminder on Home.", { tone: "good" })
    expect(load).toHaveBeenCalledWith(TODAY, 1)
    // Pressing the button doesn't open the row's sheet.
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "false")
  })

  it("says why when it is refused", async () => {
    actions.remindManager.mockResolvedValueOnce({ status: "refused", message: "Someone already reminded the Manager about this request today." })
    render(<List first={page([discountRow({ type: "remind", label: "Remind the manager", requestId: REQUEST })])} />)
    fireEvent.click(screen.getByRole("button", { name: "Remind the manager" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Someone already reminded the Manager about this request today.", { tone: "bad" }))
    expect(load).not.toHaveBeenCalled()
  })
})

describe("#432 Ask the parents for proof", () => {
  const proofRow = discountRow({ type: "proof", label: "Ask the parents for proof", requestId: REQUEST }, { task: "Sibling discount request" })
  const draft = {
    to: "the father, JUMA SAID",
    maskedPhone: "07•• ••• 214",
    whatsapp: { text: "Assalaam Alaykum Bw. JUMA SAID, WhatsApp words", templateId: "whatsapp_sibling_proof_v1" },
    sms: { text: "Assalaam Alaykum Bw. JUMA SAID. SMS words", templateId: "sms_sibling_proof_v1", segments: 2 },
  }

  it("shows the message to the masked number, then records an SMS and shows its text and the number to copy", async () => {
    actions.siblingProofDraft.mockResolvedValueOnce({ status: "ok", draft })
    actions.askForSiblingProof.mockResolvedValueOnce({
      status: "done",
      done: { by: "Rehema Mussa", at: "2026-11-15T07:00:00Z" },
      link: null,
      sms: { text: draft.sms.text, phone: "0712345214" },
    })
    load.mockResolvedValue({ status: "ok", page: page([proofRow]) })
    render(<List first={page([proofRow])} />)
    fireEvent.click(screen.getByRole("button", { name: "Ask the parents for proof" }))
    const sheet = screen.getByTestId("sheet")
    expect(sheet).toHaveAttribute("data-open", "true")
    await waitFor(() => expect(sheet).toHaveTextContent("WhatsApp words"))
    expect(sheet).toHaveTextContent("To the father, JUMA SAID · 07•• ••• 214")
    expect(sheet).not.toHaveTextContent("0712345214")

    fireEvent.click(screen.getByRole("button", { name: "Send SMS instead" }))
    await waitFor(() => expect(sheet).toHaveTextContent("SMS to 0712345214"))
    expect(sheet).toHaveTextContent("SMS words")
    expect(actions.askForSiblingProof).toHaveBeenCalledWith(REQUEST, "sms")
    expect(screen.getByRole("button", { name: "Copy the SMS" })).toBeInTheDocument()
  })

  it("Send through WhatsApp opens the tab in the click and points it at the family's chat once recorded", async () => {
    const tab = { opener: {}, closed: false, location: { href: "" }, close: vi.fn() }
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
    actions.siblingProofDraft.mockResolvedValueOnce({ status: "ok", draft })
    actions.askForSiblingProof.mockResolvedValueOnce({
      status: "done",
      done: { by: "Rehema Mussa", at: "2026-11-15T07:00:00Z" },
      link: "https://wa.me/255712345214?text=x",
      sms: null,
    })
    load.mockResolvedValue({ status: "ok", page: page([proofRow]) })
    render(<List first={page([proofRow])} />)
    fireEvent.click(screen.getByRole("button", { name: "Ask the parents for proof" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Send through WhatsApp" })).toBeInTheDocument())
    fireEvent.click(screen.getByRole("button", { name: "Send through WhatsApp" }))
    expect(open).toHaveBeenCalledWith("", "_blank")
    await waitFor(() => expect(tab.location.href).toBe("https://wa.me/255712345214?text=x"))
    expect(tab.opener).toBeNull()
    expect(screen.getByTestId("sheet")).toHaveAttribute("data-open", "false")
    open.mockRestore()
  })

  it("closes the tab when the ask is refused", async () => {
    const tab = { opener: {}, closed: false, location: { href: "" }, close: vi.fn() }
    const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
    actions.siblingProofDraft.mockResolvedValueOnce({ status: "ok", draft })
    actions.askForSiblingProof.mockResolvedValueOnce({ status: "refused", message: "The Manager has already decided this request." })
    render(<List first={page([proofRow])} />)
    fireEvent.click(screen.getByRole("button", { name: "Ask the parents for proof" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Send through WhatsApp" })).toBeInTheDocument())
    fireEvent.click(screen.getByRole("button", { name: "Send through WhatsApp" }))
    await waitFor(() => expect(tab.close).toHaveBeenCalled())
    expect(toast).toHaveBeenCalledWith("The Manager has already decided this request.", { tone: "bad" })
    open.mockRestore()
  })

  it("says why when the message can't be made", async () => {
    actions.siblingProofDraft.mockResolvedValueOnce({ status: "refused", message: "The Manager has already decided this request." })
    render(<List first={page([proofRow])} />)
    fireEvent.click(screen.getByRole("button", { name: "Ask the parents for proof" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The Manager has already decided this request.")
    fireEvent.click(screen.getByRole("button", { name: "Back" }))
    expect(screen.getByTestId("sheet")).toHaveTextContent("Due today.")
  })
})

describe("#433 Announce in group", () => {
  const message = "Assalaam Alaykum wazazi na walezi wapendwa,\n\n*Hongera na Karibu AMANI DAUDI PETRO!*"
  const feeRow = row("AMANI DAUDI PETRO", {
    key: "fee_paid:p1",
    task: "School fee paid",
    about: "KG 2",
    icon: "fees",
    action: { type: "announce", label: "Announce in group", paymentId: "p1", message, templateId: "fee_announcement_v1", whatsappHref: "https://wa.me/?text=x" },
  })

  it("shows the message, copies it and records the announcement", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    actions.announceFee.mockResolvedValueOnce({ status: "done", done: { by: "Rehema Mussa", at: "2026-11-15T07:00:00Z" } })
    load.mockResolvedValue({ status: "ok", page: page([row("AMANI DAUDI PETRO", { ...feeRow, action: null, done: "Announced by REHEMA M." })]) })
    render(<List first={page([feeRow])} />)
    fireEvent.click(screen.getAllByRole("button", { name: "Announce in group" })[0])
    const sheet = screen.getByTestId("sheet")
    expect(sheet).toHaveAttribute("data-open", "true")
    expect(sheet).toHaveTextContent("Hongera na Karibu AMANI DAUDI PETRO!")
    expect(sheet).toHaveTextContent("Name and class only. Never the amount.")

    fireEvent.click(screen.getByRole("button", { name: "Copy message" }))
    await waitFor(() => expect(actions.announceFee).toHaveBeenCalledWith("p1", "copy", "fee_announcement_v1"))
    expect(writeText).toHaveBeenCalledWith(message)
    await waitFor(() => expect(screen.getByText("Announced by REHEMA M.")).toBeInTheDocument())
  })

  it("records nothing when the copy fails", async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } })
    render(<List first={page([feeRow])} />)
    fireEvent.click(screen.getAllByRole("button", { name: "Announce in group" })[0])
    fireEvent.click(screen.getByRole("button", { name: "Copy message" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith("The message could not be copied. Select it and copy it by hand.", { tone: "bad" }))
    expect(actions.announceFee).not.toHaveBeenCalled()
  })
})

describe("who sees the card", () => {
  it("staff who may view applicants", () => {
    expect(mayReadActivity(["leads.view"])).toBe(true)
    expect(mayReadActivity(["payments.view"])).toBe(false)
    expect(mayReadActivity(["agents.approve"])).toBe(false)
    expect(mayReadActivity([])).toBe(false)
  })
})
