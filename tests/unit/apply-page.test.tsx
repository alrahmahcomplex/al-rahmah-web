import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { forwardRef, useImperativeHandle, type ImgHTMLAttributes } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ submit: vi.fn(), check: vi.fn(), reset: vi.fn(), reveal: vi.fn(() => false), refresh: vi.fn(), toast: vi.fn(), token: "fake-token" }))

vi.mock("server-only", () => ({}))
vi.mock("sonner", () => ({ toast: stubs.toast }))
vi.mock("@/lib/office", () => ({ OFFICE_PHONE: "+255 700 000 001" }))
// The page is built once per language state and served to every visitor, so
// it reads nothing from the request: any read of the cookies fails this test.
vi.mock("next/headers", () => ({
  cookies: () => {
    throw new Error("the Admission form page must not read the request")
  },
}))
// The form page must render with Supabase down: any use of a Supabase client
// fails this test.
vi.mock("@/utils/supabase/server", () => ({
  createClient: () => {
    throw new Error("the Admission form must not read Supabase to render")
  },
}))
vi.mock("@/app/apply/actions", () => ({ submitAdmissionForm: stubs.submit, checkDiscountCode: stubs.check }))
vi.mock("@/app/actions/language", () => ({ setLanguage: vi.fn().mockResolvedValue(undefined) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: stubs.refresh }) }))
vi.mock("next/image", () => ({
  default: ({ priority, ...props }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    void priority
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt ?? ""} />
  },
}))
vi.mock("@/components/turnstile-widget", () => ({
  TurnstileWidget: forwardRef(function FakeTurnstile(_: unknown, ref) {
    useImperativeHandle(ref, () => ({ reset: stubs.reset, reveal: stubs.reveal }))
    return <input type="hidden" name="cf-turnstile-response" value={stubs.token} readOnly />
  }),
}))

import { AdmissionFormSteps } from "@/app/apply/admission-form"
import { DRAFT_KEY } from "@/app/apply/draft"
import ApplyPage from "@/app/by-language/[state]/apply/page"
import { admissionYears } from "@/lib/admission-form"
import { FORM_NOTICE, FORM_NOTICE_VERSION } from "@/lib/referral-notice"

const years = admissionYears()
const DEFAULT_YEAR = years[1]
type User = ReturnType<typeof userEvent.setup>

// The live figures the form reads from /api/apply/live.
let live: { applications: number | null; discount: number | null; lowest?: number | null; highest?: number | null } = { applications: null, discount: null }

beforeEach(() => {
  document.cookie = "discount_code=; Max-Age=0; Path=/"
  // Each test opens a fresh tab: no draft, and no question in the URL.
  window.sessionStorage.clear()
  window.history.replaceState(null, "", "/apply")
  // Folds and taps answer at once, with no animation to wait for.
  document.documentElement.classList.add("rm")
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  // jsdom has no element scrolling; the page keeps the caret's box in view with it (#513).
  Element.prototype.scrollBy = vi.fn() as unknown as typeof Element.prototype.scrollBy
  live = { applications: null, discount: null }
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(live), { headers: { "content-type": "application/json" } })),
  )
  stubs.submit.mockReset()
  stubs.check.mockReset()
  stubs.reset.mockReset()
  stubs.reveal.mockReset().mockReturnValue(false)
  stubs.refresh.mockReset()
  stubs.toast.mockReset()
  stubs.token = "fake-token"
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.classList.remove("rm")
})

const W = {
  sw: {
    name: "Mwanafunzi anaitwa nani?",
    other: "Chagua darasa lingine",
    day: "Kutwa",
    girl: "Msichana",
    no: "Hapana, endelea",
    yes: "Ndiyo, ongeza mwanafunzi",
    pname: "Msimamizi ni nani?",
    father: /^Baba/,
    someone: /^Mtu mwingine/,
    student: "Jina la mwanafunzi",
    first: "Jina la kwanza",
    mother: "Mama",
    phone: "Namba ya simu ya msimamizi ni ipi?",
    next: "Endelea",
    skip: "Ruka, sina code",
    send: "Tuma maombi",
  },
  en: {
    name: "What is the student's name?",
    other: "Choose another class",
    day: "Day",
    girl: "Girl",
    no: "No, continue",
    yes: "Yes, add a student",
    pname: "Who is the custodian?",
    father: /^The father/,
    someone: /^Someone else/,
    student: "Student's name",
    first: "First name",
    mother: "Mother",
    phone: "What is the custodian's phone number?",
    next: "Continue",
    skip: "Skip, no code",
    send: "Send application",
  },
} as const

/** The question open now. */
function open() {
  const li = document.querySelector<HTMLElement>('li[data-state="open"]')
  if (!li) throw new Error("no question is open")
  return within(li)
}

async function waitForQuestion(name: string | RegExp) {
  await waitFor(() => expect(open().getByRole("heading", { name })).toBeInTheDocument())
}

// Every student on these forms has the same father: his three names follow
// the student's own name, and Space moves on through the boxes.
const FATHER = "Juma Ali Mfano"

/**
 * Types names into name boxes as a person does: a word, then Space, which
 * moves on to the next box. Focus moves once the form has re-rendered, so
 * each Space waits for it before the next word: under CI load a word typed
 * at once landed in the box before ("AMINAHASSANI") and left the last box
 * empty.
 */
async function typeNames(user: User, box: HTMLElement, text: string) {
  await user.click(box)
  const words = text.split(" ")
  for (const [i, word] of words.entries()) {
    if (word) await user.keyboard(word)
    if (i === words.length - 1) break
    const before = document.activeElement
    await user.keyboard(" ")
    await waitFor(() => expect(document.activeElement).not.toBe(before), { interval: 5 })
  }
}

/** The open question's first name box: the student's, or the custodian's First name. */
function nameBox(lang: "sw" | "en", which: "student" | "first" = "student") {
  return open().getByRole("textbox", { name: W[lang][which] })
}

async function pickClass(user: User, className: string, lang: "sw" | "en") {
  await user.click(open().getByRole("button", { name: W[lang].other }))
  const sheet = await screen.findByRole("dialog")
  await user.click(within(sheet).getByRole("button", { name: className }))
}

/** Taps Girl on the open Boy or girl question, which answers it. */
async function answerGender(user: User, lang: "sw" | "en") {
  await waitFor(() => expect(open().getByRole("radio", { name: W[lang].girl })).toBeInTheDocument())
  await user.click(open().getByRole("radio", { name: W[lang].girl }))
}

async function answerStudent(user: User, name: string, lang: "sw" | "en", { className = "STD 2", day = true } = {}) {
  await typeNames(user, nameBox(lang), `${name} ${FATHER}`)
  await user.click(open().getByRole("button", { name: W[lang].next }))
  await answerGender(user, lang)
  await waitFor(() => expect(open().getByRole("button", { name: W[lang].other })).toBeInTheDocument())
  await pickClass(user, className, lang)
  await waitFor(() => expect(open().getByRole("radio", { name: new RegExp(W[lang].day) })).toBeInTheDocument())
  if (day) await user.click(open().getByRole("radio", { name: new RegExp(W[lang].day) }))
  else await user.click(open().getByRole("button", { name: W[lang].next }))
}

/** Picks Someone else on the custodian question (#513), which opens the three name boxes. */
async function pickSomeoneElse(user: User, lang: "sw" | "en") {
  await waitForQuestion(W[lang].pname)
  await user.click(open().getByRole("radio", { name: W[lang].someone }))
}

async function answerCustodian(user: User, lang: "sw" | "en") {
  await pickSomeoneElse(user, lang)
  await typeNames(user, nameBox(lang, "first"), "Amina Hassani Mfano")
  await user.click(open().getByRole("button", { name: W[lang].next }))
  await user.click(open().getByRole("radio", { name: W[lang].mother }))
  await waitForQuestion(W[lang].phone)
  await user.type(open().getByRole("textbox"), "0700 000 900")
  await user.click(open().getByRole("button", { name: W[lang].next }))
}

/** One student, no code, through to the send question. */
async function fillToSend(user: User, lang: "sw" | "en" = "en") {
  await answerStudent(user, "Zawadi", lang)
  await waitFor(() => expect(open().getByRole("button", { name: W[lang].no })).toBeInTheDocument())
  await user.click(open().getByRole("button", { name: W[lang].no }))
  await answerCustodian(user, lang)
  await user.click(open().getByRole("button", { name: W[lang].skip }))
  await user.click(open().getByRole("button", { name: W[lang].next }))
  await waitFor(() => expect(open().getByRole("button", { name: W[lang].send })).toBeInTheDocument())
}

/** Sends, once the send button is back from any earlier send. */
async function send(user: User, label: string) {
  const button = await waitFor(() => open().getByRole("button", { name: label }))
  await user.click(button)
}

function form(language: "sw" | "en" = "en", extra: Partial<Parameters<typeof AdmissionFormSteps>[0]> = {}) {
  return <AdmissionFormSteps language={language} years={years} defaultYear={DEFAULT_YEAR} officePhone="+255 700 000 001" {...extra} />
}

// The page opened from a Referral link: `/apply?ref=<code>`.
function openedFromLink(code: string) {
  window.history.replaceState(null, "", `/apply?ref=${code}`)
}

// The code the browser remembers from an earlier link.
function remembered(code: string) {
  document.cookie = `discount_code=${code}; Path=/`
}

// A draft's names, in the boxes' shape.
const DRAFT_PARENT = { firstName: "ASHA", middleName: "ALI", lastName: "MFANO", custodian: "other" }
const DRAFT_CHILD = { firstName: "ZAWADI", fatherFirst: "JUMA", fatherMiddle: "ALI", fatherLast: "MFANO", gender: "Girl" }

function renderPage(state: "first" | "sw" | "en") {
  return ApplyPage({ params: Promise.resolve({ state }) })
}

function sentBody(call = 0) {
  const [, data] = stubs.submit.mock.calls[call] as [unknown, FormData]
  return JSON.parse(String(data.get("form")))
}

// Each test walks a whole form, which takes seconds on a loaded machine.
describe("the Admission form page", { timeout: 30_000 }, () => {
  it("renders in Swahili by default under the brand top bar, reading no Supabase", async () => {
    render(await renderPage("first"))

    expect(screen.getByRole("main")).toHaveAttribute("lang", "sw")
    expect(screen.getByText("AL-RAHMAH SCHOOLS")).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1, name: "Fomu ya Udahili" })).toHaveClass("sr-only")
    expect(screen.getByRole("button", { name: "Menyu" })).toBeInTheDocument()
    expect(open().getByRole("heading", { name: "Mwanafunzi anaitwa nani?" })).toBeInTheDocument()
    expect(screen.getByText("Kama lilivyo kwenye cheti cha kuzaliwa.")).toBeInTheDocument()
    // No language cookie yet: the first-visit card asks.
    expect(screen.getByText("Karibu!")).toBeInTheDocument()
    // One question only, and no step counter or language switch on the page.
    expect(document.querySelectorAll("li.gf-step")).toHaveLength(1)
    expect(screen.queryByText(/Hatua \d kati ya/)).not.toBeInTheDocument()
    expect(screen.queryByRole("group", { name: "Lugha" })).not.toBeInTheDocument()
  })

  it.each(["first", "sw", "en"] as const)("holds no Discount code in the %s copy, whatever the link or cookie", async (state) => {
    openedFromLink("BJN-402")
    remembered("ZERO26")
    const page = await renderPage(state)
    const { renderToString } = await import("react-dom/server")
    const html = renderToString(page)
    expect(html).not.toContain("BJN-402")
    expect(html).not.toContain("ZERO26")
  })

  it("sends once, shows each Admission Number with a copy button, and Fill in another form starts empty", async () => {
    let finish: (value: unknown) => void = () => {}
    stubs.submit.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    const user = userEvent.setup()
    render(form("sw"))
    await fillToSend(user, "sw")

    await send(user, "Tuma maombi")
    expect(open().getByRole("button", { name: "Inatuma…" })).toHaveAttribute("aria-busy", "true")
    const [, sent] = stubs.submit.mock.calls[0] as [unknown, FormData]
    expect(sent.get("cf-turnstile-response")).toBe("fake-token")
    const body = sentBody()
    expect(body.submissionKey).toMatch(/^[0-9a-f-]{36}$/)
    // The names in their parts, as the names contract on #400 asks.
    expect(body.parent).toEqual({ firstName: "AMINA", middleName: "HASSANI", lastName: "MFANO", relationship: "Mother", phone: "0700 000 900" })
    expect(body.children).toEqual([
      { firstName: "ZAWADI", fatherFirst: "JUMA", fatherMiddle: "ALI", fatherLast: "MFANO", lastNameFrom: "father_last", gender: "Girl", className: "STD 2", enrollmentYear: DEFAULT_YEAR, dayOrBoarding: "Day" },
    ])
    expect(body.discountCode).toBeUndefined()

    finish({ status: "confirmed", children: [{ fullName: "ZAWADI JUMA MFANO", admissionNumber: "ADMSN-40719" }] })
    expect(await screen.findByRole("heading", { name: "Maombi yamepokelewa!" })).toBeInTheDocument()
    expect(screen.getByText("Namba ya Udahili")).toBeInTheDocument()
    expect(screen.getByText("ADMSN-40719")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Nakili ADMSN-40719" })).toBeInTheDocument()
    expect(screen.getByText(/Hifadhi namba hii/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /\+255 700 000 001/ })).toHaveAttribute("href", "tel:+255700000001")
    // The progress bar stays full, with Start over and no Back; no offer shows without a discount.
    expect(document.querySelector('button[aria-label="Rudi"]')).toHaveAttribute("aria-hidden", "true")
    expect(screen.getByRole("button", { name: "Anza upya" })).toBeInTheDocument()
    expect(screen.queryByText(/Ofa hii ni ya muda maalumu/)).not.toBeInTheDocument()
    expect(window.sessionStorage.length).toBe(0)

    await user.click(screen.getByRole("button", { name: "Jaza fomu nyingine" }))
    expect(nameBox("sw")).toHaveValue("")

    // A new form gets a new key.
    stubs.submit.mockResolvedValue({ status: "unavailable" })
    await fillToSend(user, "sw")
    await send(user, "Tuma maombi")
    await waitFor(() => expect(stubs.submit).toHaveBeenCalledTimes(2))
    expect(sentBody(1).submissionKey).not.toBe(body.submissionKey)
  })

  it.each([
    ["rate-limited", /Umejaribu mara nyingi mno/],
    ["check-failed", /Ukaguzi wa usalama haukukamilika/],
    ["unavailable", /Hatukuweza kupokea maombi yako/],
  ])("on %s, says so, keeps the entries, resets the widget and keeps the key", async (status, text) => {
    stubs.submit.mockResolvedValue({ status })
    const user = userEvent.setup()
    render(form("sw"))
    await fillToSend(user, "sw")

    await send(user, "Tuma maombi")
    expect(await screen.findByRole("alert")).toHaveTextContent(text)
    expect(stubs.reset).toHaveBeenCalledTimes(1)
    expect(screen.getByText("AMINA HASSANI MFANO")).toBeInTheDocument()

    await send(user, "Tuma maombi")
    await waitFor(() => expect(stubs.submit).toHaveBeenCalledTimes(2))
    expect(sentBody(1).submissionKey).toBe(sentBody(0).submissionKey)
  })

  it("waits for the security check before sending", async () => {
    stubs.token = ""
    const user = userEvent.setup()
    render(form("en"))
    await fillToSend(user)

    await send(user, "Send application")
    expect(screen.getByRole("alert")).toHaveTextContent("Wait a moment for the security check to finish")
    expect(stubs.submit).not.toHaveBeenCalled()
  })

  it("shows the code-holder notice at sending when a restored draft carries a code past an unopened code question", async () => {
    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 3,
        parent: { ...DRAFT_PARENT, relationship: "Mother", relationshipDescription: "", phone: "0700 000 900", whatsapp: "" },
        children: [{ ...DRAFT_CHILD, className: "STD 2", enrollmentYear: years[1], dayOrBoarding: "Day" }],
        discountCode: "BJN-402",
        linkCode: "",
        done: ["name-1", "gender-1", "class-1", "board-1", "more", "pname", "rel", "phone", "code", "fee"],
      }),
    )
    stubs.check.mockResolvedValue({ status: "approved", amount: 40000 })
    stubs.submit.mockResolvedValue({ status: "confirmed", children: [{ fullName: "Zawadi Mfano", admissionNumber: "ADMSN-40719" }] })
    const user = userEvent.setup()
    render(form("en"))

    await waitFor(() => expect(open().getByRole("button", { name: "Send application" })).toBeInTheDocument())
    expect(open().getByText(FORM_NOTICE.en)).toBeInTheDocument()
    await send(user, "Send application")
    await waitFor(() => expect(stubs.submit).toHaveBeenCalled())
    expect(sentBody()).toMatchObject({ discountCode: "BJN-402", noticeVersion: FORM_NOTICE_VERSION })
  })

  it("leaves the words to a security check that needs a click", async () => {
    stubs.token = ""
    stubs.reveal.mockReturnValue(true)
    const user = userEvent.setup()
    render(form("en"))
    await fillToSend(user)

    await send(user, "Send application")
    expect(stubs.reveal).toHaveBeenCalled()
    expect(screen.queryByText(/Wait a moment for the security check/)).toBeNull()
    expect(stubs.submit).not.toHaveBeenCalled()
  })

  it("sends the parent back to the student's class when the year has closed", async () => {
    const next: [number, number] = [years[1], years[1] + 1]
    stubs.submit.mockResolvedValue({ status: "invalid", field: "enrollment_year", child: 0, calendar: { years: next, defaultYear: next[0] } })
    const user = userEvent.setup()
    render(form("en"))
    await fillToSend(user)

    await send(user, "Send application")
    await waitForQuestion("Which class is ZAWADI applying for?")
    expect(open().getByText("That year no longer takes applications. Choose another year.")).toBeInTheDocument()
    expect(open().getAllByRole("radio")).toHaveLength(2)
    expect(open().getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual(next.map((year) => expect.stringContaining(String(year))))
    // The cached page isn't rendered again: the refusal's years show in place.
    expect(stubs.refresh).not.toHaveBeenCalled()
  })

  it("shows the earlier send's Admission Number, and says the edits weren't saved", async () => {
    stubs.submit.mockResolvedValue({ status: "already-sent", children: [{ fullName: "Zawadi Mfano", admissionNumber: "26-0042" }], complete: true })
    const user = userEvent.setup()
    render(form("en"))
    await fillToSend(user)

    await send(user, "Send application")
    expect(await screen.findByRole("heading", { name: "Application received!" })).toBeInTheDocument()
    expect(screen.getByText("26-0042")).toBeInTheDocument()
    expect(screen.getByText(/^This form had already been sent, so the changes/)).toBeInTheDocument()
  })

  it("says plainly when the earlier send reached only some students", async () => {
    stubs.submit.mockResolvedValue({ status: "already-sent", children: [{ fullName: "Zawadi Mfano", admissionNumber: "26-0042" }], complete: false })
    const user = userEvent.setup()
    render(form("en"))
    await fillToSend(user)

    await send(user, "Send application")
    expect(await screen.findByText("26-0042")).toBeInTheDocument()
    expect(screen.getByText(/not every student on it was received/)).toBeInTheDocument()
  })

  it("with The father picked, skips the relationship, names the father on the phone question and sends him as the custodian", async () => {
    stubs.submit.mockResolvedValue({ status: "unavailable" })
    const user = userEvent.setup()
    render(form("en"))
    await answerStudent(user, "Zawadi", "en")
    await user.click(await screen.findByRole("button", { name: "No, continue" }))
    await waitForQuestion("Who is the custodian?")
    const father = open().getByRole("radio", { name: /^The father/ })
    expect(father.closest("label")).toHaveTextContent("The fatherJUMA ALI MFANO")

    await user.click(father)
    await waitForQuestion("What is JUMA's phone number?")
    expect(open().getByText(/the father\. The relationship is set to Father\./)).toHaveTextContent("Custodian: JUMA ALI MFANO, the father.")
    expect(document.querySelector("#step-pname .gf-sum-w")).toHaveTextContent("JUMA ALI MFANO · Father")
    expect(screen.queryByRole("button", { name: "Change Relationship" })).toBeNull()

    await user.type(open().getByRole("textbox"), "0700 000 900")
    await user.click(open().getByRole("button", { name: "Continue" }))
    await user.click(open().getByRole("button", { name: "Skip, no code" }))
    await user.click(open().getByRole("button", { name: "Continue" }))
    await send(user, "Send application")
    await waitFor(() => expect(stubs.submit).toHaveBeenCalled())
    expect(sentBody().parent).toEqual({ firstName: "JUMA", middleName: "ALI", lastName: "MFANO", relationship: "Father", phone: "0700 000 900" })

    // Back from the phone goes to the custodian, past the skipped relationship.
    await user.click(screen.getByRole("button", { name: "Change Number" }))
    await user.click(screen.getByRole("button", { name: "Back" }))
    await waitForQuestion("Who is the custodian?")
    // Someone else: the name boxes open and the relationship is asked again.
    await user.click(open().getByRole("radio", { name: /^Someone else/ }))
    await waitFor(() => expect(nameBox("en", "first")).toHaveFocus())
    await typeNames(user, nameBox("en", "first"), "Amina Hassani Mfano")
    await user.click(open().getByRole("button", { name: "Continue" }))
    await waitForQuestion("Who is AMINA MFANO to ZAWADI?")
    expect(open().getByRole("radio", { name: "Father" })).not.toBeChecked()
  })

  it("asks which of the father's names ends the student's name once his middle and last are in, and sends the choice (#513)", async () => {
    stubs.submit.mockResolvedValue({ status: "unavailable" })
    const user = userEvent.setup()
    render(form("en"))
    const choice = open().getByRole("radiogroup", { name: "Student's last name" })
    // Folded away until the father's middle and last names are in.
    expect(choice.closest(".gf-reveal")).toHaveAttribute("inert")
    await typeNames(user, nameBox("en"), `Zawadi ${FATHER}`)
    expect(choice.closest(".gf-reveal")).not.toHaveAttribute("inert")
    expect(within(choice).getByRole("radio", { name: /^Father's last name/ })).toBeChecked()
    expect(within(choice).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(["Father's last nameMFANO", "Father's middle nameALI"])
    await user.click(within(choice).getByRole("radio", { name: /^Father's middle name/ }))
    expect(open().getByText("Student's full name:", { exact: false })).toHaveTextContent("ZAWADI JUMA ALI")
    await user.click(open().getByRole("button", { name: "Continue" }))
    await waitForQuestion("Is ZAWADI a boy or a girl?")
    expect(document.querySelector("#step-name-1 .gf-sum-w")).toHaveTextContent("ZAWADI JUMA ALI")
    await answerGender(user, "en")
    await waitFor(() => expect(open().getByRole("button", { name: "Choose another class" })).toBeInTheDocument())
    await pickClass(user, "STD 2", "en")
    await waitFor(() => expect(open().getByRole("radio", { name: /Day/ })).toBeInTheDocument())
    await user.click(open().getByRole("radio", { name: /Day/ }))
    await user.click(await screen.findByRole("button", { name: "No, continue" }))
    await answerCustodian(user, "en")
    await user.click(open().getByRole("button", { name: "Skip, no code" }))
    await user.click(open().getByRole("button", { name: "Continue" }))
    await send(user, "Send application")
    await waitFor(() => expect(stubs.submit).toHaveBeenCalled())
    expect(sentBody().children[0]).toMatchObject({ fatherMiddle: "ALI", fatherLast: "MFANO", lastNameFrom: "father_middle" })
  })
})

// The page is built ahead of time, so a copy built in December can still be
// served in January. The form works the years out again as it opens.
describe("the admission years of a cached copy", { timeout: 30_000 }, () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    // 23:59 on 31 December in Tanzania (UTC+3): this year and next, from 1 June.
    ["2026-12-31T20:59:00Z", 2027],
    // Midnight on 1 January: the new year and the one after; before 1 June.
    ["2026-12-31T21:00:00Z", 2027],
    // 23:59 on 31 May: still before 1 June.
    ["2027-05-31T20:59:00Z", 2027],
    // Midnight on 1 June: next year's intake.
    ["2027-05-31T21:00:00Z", 2028],
  ])("at %s a copy built on 30 December sends year %i by default", async (now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(now))
    stubs.submit.mockResolvedValue({ status: "unavailable" })
    const user = userEvent.setup()
    render(<AdmissionFormSteps language="en" years={[2026, 2027]} defaultYear={2027} officePhone="+255 700 000 001" />)
    await fillToSend(user)

    await send(user, "Send application")
    await waitFor(() => expect(stubs.submit).toHaveBeenCalled())
    expect(sentBody().children[0].enrollmentYear).toBe(expected)
  })
})

describe("the Discount code question", { timeout: 30_000 }, () => {
  async function toCode(user: User, lang: "sw" | "en" = "en") {
    await answerStudent(user, "Zawadi", lang)
    await user.click(await screen.findByRole("button", { name: W[lang].no }))
    await answerCustodian(user, lang)
    await waitForQuestion(lang === "en" ? "Have a discount code?" : "Una code ya punguzo?")
  }

  it("checks a restored code when the fee question opens after a reload", async () => {
    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        version: 3,
        parent: { ...DRAFT_PARENT, relationship: "Mother", relationshipDescription: "", phone: "0700 000 900", whatsapp: "" },
        children: [{ ...DRAFT_CHILD, className: "STD 2", enrollmentYear: years[1], dayOrBoarding: "Day" }],
        discountCode: "BJN-402",
        linkCode: "",
        done: ["name-1", "gender-1", "class-1", "board-1", "more", "pname", "rel", "phone", "code"],
      }),
    )
    stubs.check.mockResolvedValue({ status: "approved", amount: 40000 })
    render(form("en"))

    await waitFor(() => expect(open().getByRole("heading", { name: "Interview fee" })).toBeInTheDocument())
    await waitFor(() => expect(stubs.check).toHaveBeenCalledWith("BJN-402"))
    expect(await open().findAllByText("TZS 40,000")).not.toHaveLength(0)
  })

  it("promises no discount when an earlier send is what went through", async () => {
    stubs.check.mockResolvedValue({ status: "approved", amount: 40000 })
    stubs.submit.mockResolvedValue({ status: "already-sent", children: [{ fullName: "Zawadi Mfano", admissionNumber: "26-0042" }], complete: true })
    const user = userEvent.setup()
    render(form("en"))
    await toCode(user, "en")
    await user.type(open().getByLabelText(/Discount code/), "BJN-402")
    await user.click(open().getByRole("button", { name: "Continue" }))
    await waitForQuestion("Interview fee")
    await user.click(open().getByRole("button", { name: "Continue" }))

    await send(user, "Send application")
    expect(await screen.findByRole("heading", { name: "Application received!" })).toBeInTheDocument()
    expect(screen.queryByText(/discount is waiting/i)).toBeNull()
  })

  it("brings the fee down for a confirmed code, opens the offer sheet, and sends the code with the notice version", async () => {
    live = { applications: 1284, discount: 10000 }
    stubs.check.mockResolvedValue({ status: "approved", amount: 40000 })
    stubs.submit.mockResolvedValue({ status: "confirmed", children: [{ fullName: "Zawadi Mfano", admissionNumber: "ADMSN-40719" }] })
    const user = userEvent.setup()
    render(form("sw"))
    await toCode(user, "sw")
    await user.type(open().getByLabelText(/Code ya Punguzo/), "BJN-402")
    await user.click(open().getByRole("button", { name: "Endelea" }))

    await waitForQuestion("Ada ya usaili")
    expect(open().getAllByText("TZS 40,000")).toHaveLength(2)
    expect(open().getByText("Umeokoa TZS 10,000")).toBeInTheDocument()
    await user.click(open().getByRole("button", { name: "Kuhusu ofa ya muda maalum" }))
    const sheet = await screen.findByRole("dialog", { name: "Ofa ya muda maalum" })
    expect(within(sheet).getByText("Nafasi ni chache: mpaka sasa tuna maombi 1,284.")).toBeInTheDocument()
    await user.click(within(sheet).getByRole("button", { name: "Sawa, nimeelewa" }))
    await user.click(open().getByRole("button", { name: "Endelea" }))
    expect(await screen.findByRole("button", { name: "Ofa ya muda maalum" })).toBeInTheDocument()

    await send(user, "Tuma maombi")
    expect(await screen.findByRole("heading", { name: "Maombi yamepokelewa!" })).toBeInTheDocument()
    expect(sentBody()).toMatchObject({ discountCode: "BJN-402", noticeVersion: FORM_NOTICE_VERSION })
    expect(screen.getByText("Punguzo lako la TZS 10,000 linakusubiri")).toBeInTheDocument()
    const offer = screen.getByRole("note")
    expect(offer).toHaveTextContent(
      "Ofa hii ni ya muda maalumu na inaweza kuondolewa wakati wowote. Pia nafasi ni chache sababu mpaka sasa tuna maombi",
    )
    expect(within(offer).getByText("1,284")).toHaveClass("gf-live")
    expect(offer).toHaveTextContent("Hivyo mlete mwanafunzi kwenye usaili mapema, Ikiwezekana mlete wiki hii ndani ya siku za kazi.")
  })

  it("states the code's own amount from its estimate, not the standard discount", async () => {
    // A Promo code or an agent with an own amount: TZS 25,000 off, whatever
    // the standard discount is.
    live = { applications: null, discount: 10000 }
    stubs.check.mockResolvedValue({ status: "approved", amount: 25000 })
    const user = userEvent.setup()
    remembered("INSTA26")
    render(form("en"))
    await toCode(user)
    expect(await screen.findByText("Well done! You save TZS 25,000 for each student.")).toBeInTheDocument()
    // The price box states the same saving, under "With your code" (prototype WhJUMnd7XoaPF4XBmGcJja v3).
    const box = open().getByText("With your code").closest(".gf-anchor") as HTMLElement
    expect(box).toHaveTextContent("Save TZS 25,000")
    expect(box).toHaveTextContent("50,000 → 25,000")
    await user.click(open().getByRole("button", { name: "Continue" }))
    await waitForQuestion("Interview fee")
    expect(open().getByText("You save TZS 25,000")).toBeInTheDocument()
  })
})
