import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const actions = vi.hoisted(() => ({ whatsapp: vi.fn(), sms: vi.fn(), beem: vi.fn() }))
vi.mock("@/app/staff/applicants/[id]/result-release-actions", () => ({
  sendResultByWhatsApp: actions.whatsapp,
  sendResultBySms: actions.sms,
  sendResultByBeem: actions.beem,
}))

import { SendResult } from "@/app/staff/applicants/[id]/result-release-send"

// The Result release section's send buttons, with the server actions stubbed.

const tab = { opener: {} as unknown, closed: false, close: vi.fn(), location: { href: "" } }

afterEach(() => {
  delete (Element.prototype as Partial<Element>).getAnimations
})

beforeEach(() => {
  actions.whatsapp.mockReset()
  actions.sms.mockReset()
  actions.beem.mockReset()
  tab.close.mockReset()
  tab.location.href = ""
  vi.spyOn(window, "open").mockImplementation(() => tab as unknown as Window)
})

function sendResult({ seenReleases, repeat }: { seenReleases: number; repeat: string | null }) {
  return render(
    <SendResult
      leadId="lead-1"
      interviewId="interview-1"
      smsNote={null}
      seenReleases={seenReleases}
      repeat={repeat}
      whatsappPreview={<p>Preview</p>}
    />,
  )
}

describe("sending a result", () => {
  it("passes on that the page saw no release, for a first send", async () => {
    actions.sms.mockResolvedValue({ status: "released", text: "Text", phone: "+255700000001", note: null })
    sendResult({ seenReleases: 0, repeat: null })
    await userEvent.click(screen.getByRole("button", { name: "Send SMS instead" }))
    expect(actions.sms).toHaveBeenCalledWith("lead-1", "interview-1", 0)
  })

  it("passes on the releases the confirmation showed when sending again", async () => {
    actions.sms.mockResolvedValue({ status: "released", text: "Text", phone: "+255700000001", note: null })
    sendResult({ seenReleases: 2, repeat: "It was already sent." })
    await userEvent.click(screen.getByRole("button", { name: "Send SMS instead" }))
    await userEvent.click(await screen.findByRole("button", { name: "Send again by SMS" }))
    expect(actions.sms).toHaveBeenCalledWith("lead-1", "interview-1", 2)
  })

  it("sends once when Send again is double-clicked", async () => {
    let finish: (value: unknown) => void = () => {}
    actions.whatsapp.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    sendResult({ seenReleases: 1, repeat: "It was already sent." })
    await userEvent.click(screen.getByRole("button", { name: "Send through WhatsApp" }))
    // jsdom runs no animations, so the dialog would leave at once. In a
    // browser it stays while it fades out, and can take a second click.
    const fading = { finished: new Promise(() => {}), cancel() {} } as unknown as Animation
    Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [fading] })
    const again = await screen.findByRole("button", { name: "Send again through WhatsApp" })
    // Two clicks before the dialog has faded out, as a fast double-click lands.
    fireEvent.click(again)
    fireEvent.click(again)
    finish({ status: "released", link: "https://wa.me/255700000001?text=Hi" })
    expect(await screen.findByRole("status")).toHaveTextContent("Recorded as sent.")
    expect(actions.whatsapp).toHaveBeenCalledTimes(1)
    expect(window.open).toHaveBeenCalledTimes(1)
  })

  it("closes the WhatsApp tab and says to reload when someone else sent it meanwhile", async () => {
    actions.whatsapp.mockResolvedValue({
      status: "refused",
      message: "This result was sent by someone else meanwhile, so nothing was sent. Reload to see it.",
    })
    sendResult({ seenReleases: 0, repeat: null })
    await userEvent.click(screen.getByRole("button", { name: "Send through WhatsApp" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("sent by someone else meanwhile")
    expect(tab.close).toHaveBeenCalled()
    expect(tab.location.href).toBe("")
  })
})

// Decision 3 A: the SMS goes through Beem, WhatsApp beside it.
const BEEM = { text: "Assalaam Alaykum MWANAISHA.", phone: "+255712345678", to: "+255 712 345 678", size: "27 characters · 1 SMS" }

function sendByBeem({ repeat = null, whatsapp = true }: { repeat?: string | null; whatsapp?: boolean } = {}) {
  return render(
    <SendResult
      leadId="lead-1"
      interviewId="interview-1"
      smsNote={null}
      seenReleases={repeat ? 1 : 0}
      repeat={repeat}
      whatsapp={whatsapp}
      beem={BEEM}
    />,
  )
}

describe("sending a result by SMS through Beem", () => {
  it("shows the SMS, the phone and its size, and says who sent it once Beem took it", async () => {
    actions.beem.mockResolvedValue({ status: "sent", line: "Sent by SMS to +255 712 345 678 today at 14:05, by ASHA." })
    sendByBeem()
    expect(screen.getByRole("group", { name: "SMS text" })).toHaveTextContent("Assalaam Alaykum MWANAISHA.")
    expect(screen.getByText("27 characters · 1 SMS")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Send result by SMS" }))
    expect(actions.beem).toHaveBeenCalledWith("lead-1", "interview-1", 0, "Assalaam Alaykum MWANAISHA.", "+255712345678")
    expect(await screen.findByRole("status")).toHaveTextContent("by ASHA.")
    expect(screen.queryByRole("group", { name: "SMS text" })).toBeNull()
    expect(screen.getByRole("button", { name: "Also send through WhatsApp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Send again" })).toBeInTheDocument()
  })

  it("offers no WhatsApp when no number can take it", () => {
    sendByBeem({ whatsapp: false })
    expect(screen.queryByRole("button", { name: "Also send through WhatsApp" })).toBeNull()
  })

  it("asks first when the result was already sent", async () => {
    actions.beem.mockResolvedValue({ status: "sent", line: "Sent." })
    sendByBeem({ repeat: "It was already sent." })
    await userEvent.click(screen.getByRole("button", { name: "Send result by SMS" }))
    expect(actions.beem).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByRole("button", { name: "Send again by SMS" }))
    expect(actions.beem).toHaveBeenCalledWith("lead-1", "interview-1", 1, "Assalaam Alaykum MWANAISHA.", "+255712345678")
  })

  it("holds WhatsApp while the SMS is sending", async () => {
    let finish: (value: unknown) => void = () => {}
    actions.beem.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    sendByBeem()
    await userEvent.click(screen.getByRole("button", { name: "Send result by SMS" }))
    const whatsapp = screen.getByRole("button", { name: "Also send through WhatsApp" })
    expect(whatsapp).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(whatsapp)
    expect(actions.whatsapp).not.toHaveBeenCalled()
    finish({ status: "sent", line: "Sent." })
    expect(await screen.findByRole("status")).toHaveTextContent("Sent.")
  })

  it("keeps Send result by SMS once WhatsApp has opened, for a family without WhatsApp", async () => {
    actions.whatsapp.mockResolvedValue({ status: "released", link: "https://wa.me/255712345678?text=Hi" })
    sendByBeem()
    await userEvent.click(screen.getByRole("button", { name: "Also send through WhatsApp" }))
    expect(await screen.findByRole("status")).toHaveTextContent("Recorded as sent. WhatsApp opened in a new tab")
    expect(screen.getByRole("button", { name: "Send result by SMS" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Also send through WhatsApp" })).toBeNull()
  })

  it("offers Try again, which asks nothing, or the copied text, when Beem didn't take it", async () => {
    actions.beem.mockResolvedValue({ status: "not_sent" })
    actions.sms.mockResolvedValue({ status: "released", text: "Text", phone: "+255712345678", note: null })
    sendByBeem()
    await userEvent.click(screen.getByRole("button", { name: "Send result by SMS" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The SMS didn't go: Beem didn't answer. Nothing was recorded.")
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(actions.beem).toHaveBeenCalledTimes(2)

    await userEvent.click(await screen.findByRole("button", { name: "Copy the text instead" }))
    expect(actions.sms).toHaveBeenCalledWith("lead-1", "interview-1", 0)
    expect(await screen.findByRole("status")).toHaveTextContent("Recorded as sent. Send this text from the office phone.")
  })

  it("offers WhatsApp or the copied text once today's SMS are used up", async () => {
    actions.beem.mockResolvedValue({ status: "limit", dailyBudget: 500 })
    sendByBeem()
    await userEvent.click(screen.getByRole("button", { name: "Send result by SMS" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Today's 500 SMS are used up, so the app can't send this one. It sends again from midnight. For now, send through WhatsApp, or copy the text and send it from the office phone.",
    )
    expect(screen.getByRole("button", { name: "Send through WhatsApp" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy the text instead" })).toBeInTheDocument()
  })
})
