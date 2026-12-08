import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { forwardRef, useImperativeHandle, type ImgHTMLAttributes } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const jar = vi.hoisted(() => ({ values: new Map<string, string>() }))
const stubs = vi.hoisted(() => ({
  submit: vi.fn(),
  reset: vi.fn(),
  reveal: vi.fn(() => false),
  redraw: vi.fn(),
  token: "fake-token",
  // What the form hears from the check (quiet mode, prototype v5).
  status: null as null | ((status: string, token: string | null) => void),
  client: vi.fn(),
  discount: vi.fn(),
  toast: vi.fn(),
  // Whether self-confirm is on, as the page reads it (#503 slice 4d-b).
  selfConfirm: false,
}))

vi.mock("@/lib/office", () => ({ OFFICE_PHONE: "+255 700 000 001" }))
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.values.has(name) ? { name, value: jar.values.get(name) } : undefined),
    has: (name: string) => jar.values.has(name),
  }),
}))
vi.mock("next/image", () => ({
  default: ({ priority, ...props }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    void priority
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt ?? ""} />
  },
}))
// The page reads only the interview discount, through the secret-key client,
// and must still render when that read fails. A staff session is never read.
vi.mock("server-only", () => ({}))
vi.mock("@/utils/supabase/server", () => ({
  createClient: () => {
    throw new Error("the Discount code page must not read a staff session")
  },
}))
vi.mock("@/utils/supabase/public-form", () => ({ publicFormClient: () => stubs.client() }))
vi.mock("@/lib/services/referral", () => ({ getInterviewDiscount: (...args: unknown[]) => stubs.discount(...args) }))
vi.mock("@/app/discount-code/actions", () => ({ registerAsAgent: stubs.submit }))
const flow = vi.hoisted(() => ({
  sendSelfConfirmNumber: vi.fn(),
  checkSelfConfirmNumber: vi.fn(),
  sendSelfConfirmEmail: vi.fn(),
  finishSelfConfirm: vi.fn(async () => null),
}))
vi.mock("@/app/discount-code/self-confirm-actions", () => flow)
vi.mock("@/app/actions/language", () => ({ setLanguage: vi.fn() }))
vi.mock("sonner", () => ({ toast: stubs.toast }))
vi.mock("@/components/turnstile-widget", () => ({
  TurnstileWidget: forwardRef(function FakeTurnstile({ action, onStatus }: { action: string; onStatus?: (status: string, token: string | null) => void }, ref) {
    useImperativeHandle(ref, () => ({ reset: stubs.reset, reveal: stubs.reveal, redraw: stubs.redraw }))
    stubs.status = onStatus ?? null
    return <input type="hidden" name="cf-turnstile-response" value={stubs.token} data-action={action} readOnly />
  }),
}))

import DiscountCodePage from "@/app/discount-code/page"

// Words public pages never use (CONTEXT.md, Discount code).
const FORBIDDEN = /agent|referral|approv|wakala|idhini/i

const WORDS = {
  sw: {
    name: "Unaitwa nani?",
    first: "Jina la kwanza",
    middle: "Jina la kati",
    last: "Jina la mwisho",
    phone: "Namba yako ya simu?",
    whatsappToggle: "Namba yangu ya WhatsApp ni tofauti",
    whatsapp: "Namba ya WhatsApp (si lazima)",
    email: "Barua pepe yako?",
    hasCode: "Tayari una code?",
    yes: "Ndiyo",
    no: "Hapana",
    code: "Code yako ya Punguzo",
    next: "Endelea",
    send: "Pata Code ya Punguzo",
    sendClaim: "Tuma",
    startOver: "Anza upya",
    back: "Rudi",
  },
  en: {
    name: "What's your name?",
    first: "First name",
    middle: "Middle name",
    last: "Last name",
    phone: "Your phone number?",
    whatsappToggle: "My WhatsApp number is different",
    whatsapp: "WhatsApp number (optional)",
    email: "Your email?",
    hasCode: "Do you already have a Discount code?",
    yes: "Yes",
    no: "No",
    code: "Your Discount code",
    next: "Continue",
    send: "Get Discount code",
    sendClaim: "Send",
    startOver: "Start over",
    back: "Back",
  },
} as const

type Lang = keyof typeof WORDS
type User = ReturnType<typeof userEvent.setup>

const REGISTERED = {
  status: "registered",
  code: "RAJ-124",
  link: "https://alrahmah.example/apply?ref=RAJ-124",
  email: "rehema@example.test",
}

beforeEach(() => {
  jar.values.clear()
  // The first-visit language card has its own tests; these pages have a language.
  jar.values.set("lang", "sw")
  stubs.submit.mockReset()
  stubs.reset.mockReset()
  stubs.reveal.mockReset().mockReturnValue(false)
  stubs.redraw.mockReset()
  stubs.status = null
  stubs.toast.mockReset()
  stubs.token = "fake-token"
  stubs.selfConfirm = false
  stubs.client.mockReset().mockReturnValue({
    secret: "client",
    rpc: (fn: string) => ({
      abortSignal: async () => (fn === "self_confirm_open" ? { data: stubs.selfConfirm, error: null } : { data: null, error: { message: "not stubbed" } }),
    }),
  })
  stubs.discount.mockReset().mockResolvedValue({ ok: true, data: 10000 })
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  // Each test starts with no draft from the one before (#503 slice 4d).
  window.sessionStorage.clear()
})

const DRAFT_KEY = "al-rahmah:discount-code-draft"
const storedDraft = () => JSON.parse(window.sessionStorage.getItem(DRAFT_KEY) ?? "null") as Record<string, unknown> | null

// The open question: the only step whose controls can be used.
function openStep() {
  const step = document.querySelector<HTMLElement>('li[data-state="open"]')
  if (!step) throw new Error("no open step")
  return within(step)
}

async function next(user: User, lang: Lang = "sw") {
  await user.click(openStep().getByRole("button", { name: WORDS[lang].next }))
}

const box = (lang: Lang, which: "first" | "middle" | "last") => screen.getByRole("textbox", { name: WORDS[lang][which] })

// A full name typed into the first box: each space moves on to the next box.
async function typeName(user: User, lang: Lang = "sw", name = "Rehema Ali Juma") {
  await user.type(box(lang, "first"), name)
}

// Walks every question up to the send step. `code`: answer the code
// question with Yes and this code; otherwise No, which skips the code box.
async function fill(user: User, lang: Lang = "sw", { whatsapp = "", code = "" } = {}) {
  const t = WORDS[lang]
  await typeName(user, lang)
  await next(user, lang)
  await user.type(screen.getByLabelText(t.phone), "0712 345 678")
  if (whatsapp) {
    await user.click(screen.getByRole("button", { name: t.whatsappToggle }))
    await user.type(screen.getByLabelText(t.whatsapp), whatsapp)
  }
  await next(user, lang)
  await user.type(screen.getByLabelText(t.email), "rehema@example.test")
  await next(user, lang)
  if (code) {
    await user.click(screen.getByRole("radio", { name: t.yes }))
    await user.type(await screen.findByLabelText(t.code), code)
    await next(user, lang)
    await screen.findByRole("button", { name: t.sendClaim })
  } else {
    await user.click(screen.getByRole("radio", { name: t.no }))
    await screen.findByRole("button", { name: t.send })
  }
}

async function send(user: User, lang: Lang = "sw", claim = false) {
  await user.click(screen.getByRole("button", { name: claim ? WORDS[lang].sendClaim : WORDS[lang].send }))
}

describe("the Discount code page", { timeout: 30_000 }, () => {

  it("renders in Swahili under the COMPLEX top bar, one question at a time, with the database's discount", async () => {
    render(await DiscountCodePage())

    expect(stubs.discount).toHaveBeenCalledWith(expect.objectContaining({ secret: "client" }))
    expect(screen.getByRole("main")).toHaveAttribute("lang", "sw")
    expect(screen.getByText("AL-RAHMAH COMPLEX")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Al-Rahmah: ukurasa wa nyumbani" })).toHaveAttribute("href", "https://alrahmahcomplex.or.tz/")
    expect(screen.getByRole("heading", { level: 1, name: "Code ya Punguzo" })).toHaveClass("sr-only")
    expect(screen.getByRole("button", { name: "Menyu" })).toBeInTheDocument()
    expect(screen.getByText(/TZS 10,000/)).toHaveTextContent(/ada ya usaili/)
    expect(screen.getByText(/TZS 10,000/)).toHaveTextContent(/Ofisi ya Masoko itakapothibitisha/)
    expect(openStep().getByRole("heading", { name: WORDS.sw.name })).toBeInTheDocument()
    expect(screen.queryByLabelText(WORDS.sw.phone)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: WORDS.sw.send })).not.toBeInTheDocument()
    // The security check waits for the send step.
    expect(document.querySelector('input[name="cf-turnstile-response"]')).toBeNull()
    expect(screen.queryByText("Karibu!")).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(FORBIDDEN)
  })

  it.each([
    ["the secret key is missing", () => stubs.client.mockReturnValue(null)],
    ["the client can't be made", () => stubs.client.mockImplementation(() => { throw new Error("no url") })],
    ["the read fails", () => stubs.discount.mockResolvedValue({ ok: false, error: "unavailable" })],
    ["the read throws", () => stubs.discount.mockRejectedValue(new Error("fetch failed"))],
  ])("still renders, naming no figure, when %s", async (_, breakIt) => {
    breakIt()
    render(await DiscountCodePage())
    expect(screen.getByText(/punguzo kwenye ada ya usaili, Ofisi ya Masoko itakapothibitisha/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/TZS/)

    jar.values.set("lang", "en")
    render(await DiscountCodePage())
    expect(screen.getByText(/get a discount on the interview fee once the Marketing Office confirms/)).toBeInTheDocument()
  })

  // The check stays out of sight (owner, prototype v5): sent before it has
  // passed, the button just says it is sending, and the form sends by itself.
  it("waits quietly for the security check, then sends by itself", async () => {
    stubs.token = ""
    stubs.submit.mockResolvedValue(REGISTERED)
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await fill(user)
    await send(user)

    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByRole("button", { name: "Inatuma…" })).toHaveAttribute("aria-busy", "true")
    expect(stubs.submit).not.toHaveBeenCalled()

    act(() => stubs.status?.("ready", "late-token"))
    await waitFor(() => expect(stubs.submit).toHaveBeenCalledTimes(1))
    expect((stubs.submit.mock.calls[0][1] as FormData).get("cf-turnstile-response")).toBe("late-token")
  })

  it("lets a check that needs a click speak for itself, keeping the entries and sending nothing", async () => {
    stubs.token = ""
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await fill(user)
    act(() => stubs.status?.("needsClick", null))
    await send(user)

    expect(stubs.reveal).toHaveBeenCalled()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(box("sw", "first")).toHaveValue("REHEMA")
    expect(stubs.submit).not.toHaveBeenCalled()
  })

  it("says a check that didn't load can run again, keeping the entries, and draws it again in place", async () => {
    stubs.token = ""
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await fill(user)
    act(() => stubs.status?.("failed", null))
    await send(user)

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Ukaguzi wa usalama haukufunguka. Bonyeza kitufe hapa chini kurudia ukaguzi. Ulichojaza kimehifadhiwa, hutahitaji kuandika taarifa zako upya.",
    )
    await user.click(screen.getByRole("button", { name: "Rudia ukaguzi" }))
    expect(stubs.redraw).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(box("sw", "first")).toHaveValue("REHEMA")

    // Failing again says so, and points to the internet connection or the office.
    act(() => stubs.status?.("failed", null))
    expect(screen.getByRole("alert")).toHaveTextContent(/bado haufunguki.*piga simu ofisini/)
    expect(stubs.submit).not.toHaveBeenCalled()
  })

  it("names what the code takes off in the share message when it takes something off now", async () => {
    stubs.submit.mockResolvedValue({ ...REGISTERED, discount: 10000 })
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await fill(user)
    await send(user)

    const href = (await screen.findByRole("link", { name: "Shiriki kwenye WhatsApp" })).getAttribute("href")!
    const text = decodeURIComponent(href.slice("https://wa.me/?text=".length))
    expect(text).toBe(
      `Jaza fomu ya udahili ya Al-Rahmah Complex kupitia kiungo hiki. Code yangu ya Punguzo, RAJ-124, itakuwa imeshajazwa na inakupa punguzo la TZS 10,000 kwenye ada ya usaili: ${REGISTERED.link}`,
    )
  })

  it.each([
    ["rate-limited", /Umejaribu mara nyingi mno/],
    ["check-failed", /Ukaguzi wa usalama haukukamilika/],
    ["unavailable", /Hatukuweza kukupatia code kwa sasa/],
  ])("on %s, says so under the send step, keeps the entries and resets the widget", async (status, text) => {
    stubs.submit.mockResolvedValue({ status })
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await fill(user, "sw", { whatsapp: "0754 000 111" })
    await send(user)

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(text)
    expect(openStep().getByRole("alert")).toBe(alert)
    expect(await screen.findByRole("button", { name: WORDS.sw.send })).toBeEnabled()
    expect(stubs.reset).toHaveBeenCalledTimes(1)
    expect(box("sw", "last")).toHaveValue("JUMA")
    expect(screen.getByLabelText(WORDS.sw.phone)).toHaveValue("0712 345 678")
    expect(screen.getByLabelText(WORDS.sw.whatsapp)).toHaveValue("0754 000 111")
  })

  it("sends a claim with Ndiyo and the code, then shows the claimed code and says to check spam", async () => {
    stubs.submit.mockResolvedValue({ status: "claimed", code: "RAJ-407", link: "https://alrahmah.example/apply?ref=RAJ-407" })
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await fill(user, "sw", { code: "raj--407" })
    expect(screen.getByText("RAJ-407")).toBeInTheDocument()
    expect(screen.getByText(/Tunalinganisha code hii na namba yako ya simu/)).toBeInTheDocument()
    await send(user, "sw", true)

    const [, sent] = stubs.submit.mock.calls[0] as [unknown, FormData]
    expect(sent.get("has_code")).toBe("yes")
    expect(sent.get("code")).toBe("RAJ-407")
    expect(await screen.findByRole("heading", { level: 1, name: "Ombi limepokelewa" })).toHaveFocus()
    expect(screen.getByText("RAJ-407")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Shiriki kwenye WhatsApp" })).toBeInTheDocument()
    expect(screen.getByText(/Ofisi ya Masoko itathibitisha barua pepe yako/)).toHaveTextContent(/angalia spam/)
    expect(document.body.textContent).not.toMatch(FORBIDDEN)
  })
})

describe("Start over", { timeout: 30_000 }, () => {

  it("the finished screen has no progress bar and no Start over, and the draft is gone", async () => {
    stubs.submit.mockResolvedValue(REGISTERED)
    const user = userEvent.setup()
    const { container } = render(await DiscountCodePage())
    await fill(user)
    expect(storedDraft()).not.toBeNull()
    await send(user)
    await screen.findByRole("heading", { level: 1, name: "Code yako ya Punguzo" })

    expect(container.querySelector(".gf-bar-row")).toBeNull()
    expect(screen.queryByRole("button", { name: WORDS.sw.startOver })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: WORDS.sw.back })).not.toBeInTheDocument()
    expect(storedDraft()).toBeNull()
  })
})

// The answers stay in the tab's sessionStorage through a reload (owner, prototype v60).
describe("the draft", { timeout: 30_000 }, () => {
  it("brings the answers back after a reload and opens the first question not answered", async () => {
    const user = userEvent.setup()
    const first = render(await DiscountCodePage())
    await typeName(user)
    await next(user)
    await user.type(screen.getByLabelText(WORDS.sw.phone), "0712 345 678")
    await next(user)
    expect(storedDraft()).toMatchObject({ firstName: "REHEMA", middleName: "ALI", lastName: "JUMA", phone: "0712 345 678", answered: ["name", "phone"] })
    // Never the security check's token.
    expect(JSON.stringify(storedDraft())).not.toContain("fake-token")
    first.unmount()

    render(await DiscountCodePage())
    expect(await screen.findByLabelText(WORDS.sw.email)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Badilisha Jina" })).toBeInTheDocument()
    expect(screen.getByText("REHEMA ALI JUMA")).toBeInTheDocument()
  })
})

// While self-confirm is on (#503 slice 4d-b), no email question before the
// send: the email is asked on the email path, or when a send needs one.
describe("self-confirm's order", { timeout: 30_000 }, () => {
  async function toReview(user: User, answer: "yes" | "no") {
    await typeName(user)
    await next(user)
    await user.type(screen.getByLabelText(WORDS.sw.phone), "0712 345 678")
    await next(user)
    // No email question here.
    expect(screen.queryByLabelText(WORDS.sw.email)).not.toBeInTheDocument()
    if (answer === "yes") {
      await user.click(screen.getByRole("radio", { name: WORDS.sw.yes }))
      await user.type(await screen.findByLabelText(WORDS.sw.code), "ABC123")
      await next(user)
      await screen.findByRole("button", { name: WORDS.sw.sendClaim })
    } else {
      await user.click(screen.getByRole("radio", { name: WORDS.sw.no }))
      await screen.findByRole("button", { name: WORDS.sw.send })
    }
  }

  it("a new agent goes from the phone to the code question, sees the code comes at the end (O-N61), and Send opens the choice", async () => {
    stubs.selfConfirm = true
    stubs.submit.mockResolvedValue({
      status: "self-confirm",
      attempt: "6f1c2c1e-1b2d-4c3e-9f4a-5b6c7d8e9f01",
      mobileOnRecord: true,
      typedMatches: true,
      canText: true,
      emailOnRecord: false,
      emailOpen: true,
      email: "",
      phone: "0712 345 678",
      newAgent: true,
      code: "RAJ-124",
    })
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await toReview(user, "no")
    expect(screen.getByText(/Code yako ya Punguzo itaanza na/)).toHaveTextContent(/Utaiona code yote mwishoni\./)

    await send(user)
    const [, sent] = stubs.submit.mock.calls[0] as [unknown, FormData]
    expect(sent.get("flow")).toBe("self-confirm")
    expect(sent.get("email")).toBe("")
    expect(await screen.findByRole("radio", { name: /Kwa namba ya simu/ })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: /Kwa barua pepe/ })).toBeInTheDocument()
  })

  // No SMS possible: the choice offers only today's claim by email (owner, prototype v6 item 3).
  const officeEmail = {
    status: "self-confirm",
    attempt: "",
    mobileOnRecord: false,
    typedMatches: false,
    canText: false,
    emailOnRecord: false,
    emailOpen: false,
    emailClaim: true,
    email: "",
    phone: "0712 345 678",
  }

  it("a code holder's review says the names are matched first (O-N1); a code the office checks goes on to the choice, by email only, then today's claim", async () => {
    stubs.selfConfirm = true
    stubs.submit.mockResolvedValueOnce(officeEmail)
    const user = userEvent.setup()
    render(await DiscountCodePage())
    await toReview(user, "yes")
    expect(screen.getByText("Tunalinganisha code hii na majina yako. Kisha utachagua jinsi ya kuingia, na kuweka nenosiri mwenyewe.")).toBeInTheDocument()

    await send(user, "sw", true)
    // No email question on the form: the choice first, by email only, already picked.
    const byEmail = await screen.findByRole("radio", { name: /Kwa barua pepe/ })
    expect(byEmail).toBeChecked()
    expect(byEmail).toHaveAccessibleName(/Ofisi ya Masoko italithibitisha kwanza/)
    expect(screen.queryByRole("radio", { name: /Kwa namba ya simu/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: WORDS.sw.next }))

    const email = await screen.findByLabelText(WORDS.sw.email)
    await user.type(email, "rehema@example.test")
    stubs.submit.mockResolvedValueOnce({ status: "claimed", code: "ABC-123", link: "https://example.test/apply?code=ABC-123", discount: null })
    await user.click(screen.getByRole("button", { name: WORDS.sw.next }))
    await screen.findByRole("heading", { name: "Ombi limepokelewa" })
    const [, again] = stubs.submit.mock.calls[1] as [unknown, FormData]
    expect(again.get("email")).toBe("rehema@example.test")
    expect(again.get("flow")).toBe("claim")
    expect(again.get("has_code")).toBe("yes")
    expect(again.get("cf-turnstile-response")).toBe("fake-token")
  })
})
