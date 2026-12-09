// @vitest-environment jsdom
import { forwardRef, useImperativeHandle, type ImgHTMLAttributes } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ submit: vi.fn(), check: vi.fn(), reset: vi.fn(), reveal: vi.fn(() => false), refresh: vi.fn(), toast: vi.fn(), token: "fake-token" }))

vi.mock("server-only", () => ({}))
vi.mock("sonner", () => ({ toast: stubs.toast, Toaster: () => null }))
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
vi.mock("@/components/kit/turnstile-widget", () => ({
  TurnstileWidget: forwardRef(function FakeTurnstile(_: unknown, ref) {
    useImperativeHandle(ref, () => ({ reset: stubs.reset, reveal: stubs.reveal }))
    return <input type="hidden" name="cf-turnstile-response" value={stubs.token} readOnly />
  }),
}))

import ApplyPage from "@/app/by-language/[state]/apply/page"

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

// The page opened from a Referral link: `/apply?ref=<code>`.
function openedFromLink(code: string) {
  window.history.replaceState(null, "", `/apply?ref=${code}`)
}

// The code the browser remembers from an earlier link.
function remembered(code: string) {
  document.cookie = `discount_code=${code}; Path=/`
}

function renderPage(state: "first" | "sw" | "en") {
  return ApplyPage({ params: Promise.resolve({ state }) })
}

// Each test walks a whole form, which takes seconds on a loaded machine.
describe("the Admission form page", { timeout: 30_000 }, () => {
  it.each(["first", "sw", "en"] as const)("holds no Discount code in the %s copy, whatever the link or cookie", async (state) => {
    openedFromLink("BJN-402")
    remembered("ZERO26")
    const page = await renderPage(state)
    const { renderToString } = await import("react-dom/server")
    const html = renderToString(page)
    expect(html).not.toContain("BJN-402")
    expect(html).not.toContain("ZERO26")
  })
})
