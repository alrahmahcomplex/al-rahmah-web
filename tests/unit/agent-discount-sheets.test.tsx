import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({
  agentImpact: vi.fn(),
  saveAgent: vi.fn(),
  standardImpact: vi.fn(),
  saveStandard: vi.fn(),
  checkPromo: vi.fn(),
  createPromo: vi.fn(),
  promoImpact: vi.fn(),
  updatePromo: vi.fn(),
  changePromoState: vi.fn(),
}))
vi.mock("@/app/staff/agents/discount-actions", () => ({
  readAgentDiscountImpact: actions.agentImpact,
  saveAgentDiscount: actions.saveAgent,
  readStandardDiscountImpact: actions.standardImpact,
  saveStandardDiscount: actions.saveStandard,
}))
// The address the Promo codes page reads: ?open=<id> opens that code's sheet (top bar search).
const address = vi.hoisted(() => ({ search: "" }))
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(address.search),
  // The Promo code sheet's Delete code view (#648) leaves through the router.
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}))
vi.mock("@/app/staff/_delete-records/actions", () => ({
  readDeletePreview: vi.fn(async () => ({ status: "refused", error: "unavailable" })),
  deleteRecordAction: vi.fn(),
}))
vi.mock("@/app/staff/promo-codes/actions", () => ({
  checkPromoCode: actions.checkPromo,
  createPromo: actions.createPromo,
  readPromoImpact: actions.promoImpact,
  updatePromo: actions.updatePromo,
  changePromoState: actions.changePromoState,
}))

import { AgentDiscountChange, type DiscountAgent } from "@/app/staff/agents/discount-sheet"
import { StandardDiscountChange } from "@/app/staff/agents/standard-discount-sheet"
import { PromoSheet } from "@/app/staff/promo-codes/promo-sheet"
import type { PromoCode } from "@/lib/services/promo-codes"

// The discount sheets in the kit (#330), with the server actions stubbed:
// the amount and the choice typed are what reach the action, and a role
// without discount_codes.manage gets no way to change them.

const AGENT: DiscountAgent = {
  id: "agent-1",
  fullName: "Neema Asha Sheet",
  code: "NAS-101",
  phone: "+255 700 000 401",
  status: { label: "Approved", tone: "good" },
  studentCount: 2,
  interviewDiscount: null,
  retired: false,
}

const PROMO: PromoCode = {
  id: "promo-1",
  code: "INSTA26",
  name: "Instagram ad",
  note: null,
  amount: 20_000,
  endsOn: null,
  state: "active",
  effectiveState: "active",
  studentCount: 0,
  unpaidCount: 0,
  createdAt: "2026-11-01T08:00:00Z",
  updatedAt: "2026-11-01T08:00:00Z",
}

const NO_FAMILIES = { status: "ready", families: [] }
const SAVED = { status: "saved", message: "Saved." }

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset()
  actions.agentImpact.mockResolvedValue(NO_FAMILIES)
  actions.standardImpact.mockResolvedValue(NO_FAMILIES)
  actions.promoImpact.mockResolvedValue(NO_FAMILIES)
  actions.checkPromo.mockResolvedValue({ status: "available", code: "NEWCODE" })
  for (const save of [actions.saveAgent, actions.saveStandard, actions.createPromo, actions.updatePromo]) save.mockResolvedValue(SAVED)
  Element.prototype.scrollIntoView = vi.fn()
})

async function replace(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.clear(field)
  await user.type(field, text)
}

describe("an agent's discount sheet", () => {

  it("sends null when an agent with an own amount goes back to the standard", async () => {
    const user = userEvent.setup()
    render(<AgentDiscountChange agent={{ ...AGENT, interviewDiscount: 30_000 }} standard={20_000} canManage open onOpenChange={vi.fn()} />)

    const sheet = await screen.findByRole("dialog", { name: AGENT.fullName })
    expect(within(sheet).getByRole("radio", { name: /Own amount/ })).toBeChecked()
    await user.click(within(sheet).getByRole("radio", { name: /Standard, TZS 20,000 off/ }))
    await user.type(within(sheet).getByLabelText("Reason"), "Back to the standard")
    await user.click(within(sheet).getByRole("button", { name: "Save" }))

    await waitFor(() => expect(actions.saveAgent).toHaveBeenCalledTimes(1))
    expect(actions.saveAgent).toHaveBeenCalledWith(AGENT.id, null, "Back to the standard", { code: AGENT.code, standard: 20_000 })
  })
})

describe("the standard discount sheet", () => {
  it("sends the amount typed, as a number, with the reason", async () => {
    const user = userEvent.setup()
    render(<StandardDiscountChange amount={20_000} agentsOnStandard={4} open onOpenChange={vi.fn()} />)

    const sheet = await screen.findByRole("dialog", { name: "Standard discount" })
    await replace(user, within(sheet).getByLabelText("Amount off the TZS 50,000 interview fee"), "15000")
    await user.type(within(sheet).getByLabelText("Reason"), "New term")
    await user.click(within(sheet).getByRole("button", { name: "Save" }))

    await waitFor(() => expect(actions.saveStandard).toHaveBeenCalledTimes(1))
    expect(actions.saveStandard).toHaveBeenCalledWith(15_000, "New term")
  })
})

const ORIGIN = "http://localhost:3000"

function promoSheet(promo: PromoCode | null, canManage = true) {
  return (
    <PromoSheet
      open
      onOpenChange={() => {}}
      promo={promo}
      origin={ORIGIN}
      highestAgentAmount={30_000}
      canManage={canManage}
      statePending={false}
      stateRefusal={null}
      onChangeState={() => {}}
      onSaved={() => {}}
    />
  )
}

describe("the Promo code sheet", () => {

  it("saves a new amount and last day with the reason, against the code as it was", async () => {
    const user = userEvent.setup()
    render(promoSheet(PROMO))
    const sheet = await screen.findByRole("dialog", { name: PROMO.code })
    await replace(user, within(sheet).getByLabelText("Amount off the TZS 50,000 fee"), "22000")
    await user.click(within(sheet).getByText("More options"))
    await user.type(within(sheet).getByLabelText("Ends on"), "31/12/2026")
    await user.type(within(sheet).getByLabelText("Reason"), "Longer campaign")
    await user.click(within(sheet).getByRole("button", { name: "Save" }))

    await waitFor(() => expect(actions.updatePromo).toHaveBeenCalledTimes(1))
    expect(actions.updatePromo).toHaveBeenCalledWith(PROMO.id, { name: PROMO.name, amount: 22_000, endsOn: "2026-12-31", note: null }, "Longer campaign", {
      code: PROMO.code,
      amount: PROMO.amount,
      endsOn: PROMO.endsOn,
    })
  })

  it("never saves while the last day holds text that is not a date", async () => {
    const user = userEvent.setup()
    render(promoSheet(PROMO))
    const sheet = await screen.findByRole("dialog", { name: PROMO.code })
    await replace(user, within(sheet).getByLabelText("Amount off the TZS 50,000 fee"), "22000")
    await user.click(within(sheet).getByText("More options"))
    await user.type(within(sheet).getByLabelText("Ends on"), "31/13/20")
    await user.type(within(sheet).getByLabelText("Reason"), "Longer campaign")
    await user.click(within(sheet).getByRole("button", { name: "Save" }))

    await waitFor(() => expect(within(sheet).getByLabelText("Ends on")).toHaveAttribute("aria-invalid", "true"))
    expect(actions.updatePromo).not.toHaveBeenCalled()
  })
})

describe("sharing a Promo code", () => {

  it("drops an edited message once a new amount is saved, so it never offers the old fee", async () => {
    const user = userEvent.setup()
    const { rerender } = render(promoSheet(PROMO))
    await user.click(within(await screen.findByRole("dialog", { name: PROMO.code })).getByRole("button", { name: "Share promo code" }))
    let sheet = await screen.findByRole("dialog", { name: `Share ${PROMO.code}` })
    await user.type(within(sheet).getByLabelText("Message to send"), " See you soon.")
    await user.click(within(sheet).getByRole("button", { name: "Back" }))

    // Staff type the new amount and save; the page brings the saved code back with it.
    await replace(user, within(await screen.findByRole("dialog", { name: PROMO.code })).getByLabelText("Amount off the TZS 50,000 fee"), "25000")
    rerender(promoSheet({ ...PROMO, amount: 25_000 }))
    await user.click(within(await screen.findByRole("dialog", { name: PROMO.code })).getByRole("button", { name: "Share promo code" }))
    sheet = await screen.findByRole("dialog", { name: `Share ${PROMO.code}` })
    const message = (within(sheet).getByLabelText("Message to send") as HTMLTextAreaElement).value
    expect(message).toContain("25,000/= off")
    expect(message).toContain("only 25,000/=")
    expect(message).not.toContain("See you soon.")
  })
})
