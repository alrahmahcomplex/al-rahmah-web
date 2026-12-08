import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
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
const List = ({ first }: { first: ActivityScreenPage }) => <ActivityList first={first} today={TODAY} />

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset()
  toast.mockReset()
})

const discountRow = (step: ActivityStep | null, extra: Partial<ActivityView> = {}) =>
  row("AMANI DAUDI PETRO", { key: "discount_request:r1", task: "Staff child discount request", about: "KG 2", icon: "discounts", action: step, ...extra })
const REQUEST = "00000000-0000-4000-8000-000000000001"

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
})

describe("who sees the card", () => {
  it("staff who may view applicants", () => {
    expect(mayReadActivity(["leads.view"])).toBe(true)
    expect(mayReadActivity(["payments.view"])).toBe(false)
    expect(mayReadActivity(["agents.approve"])).toBe(false)
    expect(mayReadActivity([])).toBe(false)
  })
})
