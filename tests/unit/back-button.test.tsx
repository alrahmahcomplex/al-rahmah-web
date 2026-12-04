import { createEvent, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { BackButton, PageHeader } from "@/components/kit"

const back = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back, push: vi.fn() }),
  usePathname: () => "/staff/family",
}))

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

/** The tab's entries as the Navigation API lists them, and the current one. */
function stubEntries(urls: string[], index: number, { sameDocument = true }: { sameDocument?: boolean } = {}) {
  Object.defineProperty(window, "navigation", {
    configurable: true,
    value: { canGoBack: index > 0, currentEntry: { index }, entries: () => urls.map((url) => ({ url, sameDocument })) },
  })
}

/** The tab's note, as a reload reads it back. */
function noteSays(note: { path: string; from: string | null; back?: true }) {
  sessionStorage.setItem("kit:page-trail", JSON.stringify(note))
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type: "reload" } as PerformanceNavigationTiming])
}

/** Clicks the link and says whether the click was kept from following it. */
function click(link: HTMLElement, init: MouseEventInit = {}) {
  const event = createEvent.click(link, { button: 0, ...init })
  fireEvent(link, event)
  return event.defaultPrevented
}

describe("BackButton", () => {
  beforeEach(() => {
    back.mockClear()
    Reflect.deleteProperty(window, "navigation")
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it("is a link to its fallback, named Back", () => {
    render(<BackButton fallback="/staff/applicants" />)
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/staff/applicants")
  })

  it("goes back in the tab when the page before is the app's", () => {
    render(<BackButton fallback="/staff/applicants" cameFromApp />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(true)
    expect(back).toHaveBeenCalledOnce()
  })

  it("passes the page's own entries, such as a record's tabs, where the browser lists them", () => {
    const origin = window.location.origin
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {})
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: {
        currentEntry: { index: 2 },
        entries: () => [`${origin}/staff/applicants`, `${origin}/staff/applicants/a`, `${origin}/staff/applicants/a?tab=interview`].map((url) => ({ url })),
      },
    })
    // No pageParams: a page's tabs (?tab=) are passed by default.
    render(<BackButton fallback="/staff/applicants" cameFromApp />)
    click(screen.getByRole("link", { name: "Back" }))
    expect(go).toHaveBeenCalledWith(-2)
    expect(back).not.toHaveBeenCalled()
    go.mockRestore()
  })

  it("steps once when a page names no steps of its own", () => {
    const origin = window.location.origin
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {})
    Object.defineProperty(window, "navigation", {
      configurable: true,
      value: {
        currentEntry: { index: 2 },
        entries: () => [`${origin}/students`, `${origin}/students?year=2026`, `${origin}/students?tab=x`].map((url) => ({ url })),
      },
    })
    render(<BackButton fallback="/students" cameFromApp pageParams={[]} />)
    click(screen.getByRole("link", { name: "Back" }))
    expect(go).not.toHaveBeenCalled()
    expect(back).toHaveBeenCalledOnce()
    go.mockRestore()
  })

  it("on a page the back button reached, goes back to the earlier staff page the browser lists", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/staff/applicants/a`, `${origin}/staff/family`, `${origin}/staff/applicants/b`], 1)
    noteSays({ path: "/staff/family", from: null, back: true })
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(true)
    expect(back).toHaveBeenCalledOnce()
  })

  it("on a page the back button reached, follows its fallback when the page before is outside `within`", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/apply`, `${origin}/staff/family`], 1)
    noteSays({ path: "/staff/family", from: null, back: true })
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("follows its fallback when the note names a page before that the browser no longer lists", () => {
    // A page opened from a link, then a form on another page sent with a replace: that entry is gone.
    const origin = window.location.origin
    stubEntries([`${origin}/staff/family`, `${origin}/staff/family`], 1)
    noteSays({ path: "/staff/family", from: "/staff/applicants/a/reopen" })
    render(<BackButton fallback="/staff/applicants" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("goes back when the note and the browser's entries agree", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/staff/follow-ups`, `${origin}/staff/family`], 1)
    noteSays({ path: "/staff/family", from: "/staff/follow-ups" })
    render(<BackButton fallback="/staff/applicants" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(true)
    expect(back).toHaveBeenCalledOnce()
  })

  it("opened directly, then the query changed (a list's year), goes back to the same page as it was", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/staff/family`, `${origin}/staff/family?year=2026`], 1)
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(true)
    expect(back).toHaveBeenCalledOnce()
  })

  it("a new address of the same page pasted into the tab follows its fallback", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/staff/family?students=a,b`, `${origin}/staff/family?students=c,d`], 1, { sameDocument: false })
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("opened directly, then only its tab changed, follows its fallback", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/staff/family`, `${origin}/staff/family?tab=fees`], 1)
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("opened directly, follows its fallback even when the tab held staff pages before (#509)", () => {
    const origin = window.location.origin
    stubEntries([`${origin}/staff/applicants`, `${origin}/staff/family`], 1)
    noteSays({ path: "/staff/family", from: null })
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("follows its fallback when the page was opened directly", () => {
    render(<BackButton fallback="/staff/applicants" cameFromApp={false} />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("counts a tab with no note of the page before as opened directly", () => {
    render(<BackButton fallback="/staff" within="/staff" />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("leaves a Ctrl, Cmd, Shift or middle click to the browser, which opens the fallback", () => {
    render(<BackButton fallback="/staff/applicants" cameFromApp />)
    const link = screen.getByRole("link", { name: "Back" })
    expect(click(link, { ctrlKey: true })).toBe(false)
    expect(click(link, { metaKey: true })).toBe(false)
    expect(click(link, { shiftKey: true })).toBe(false)
    expect(click(link, { button: 1 })).toBe(false)
    expect(back).not.toHaveBeenCalled()
  })

  it("runs onBack in place of going anywhere", () => {
    const onBack = vi.fn()
    render(<BackButton fallback="/staff" cameFromApp={false} onBack={onBack} label="Back to the list" />)
    expect(click(screen.getByRole("link", { name: "Back to the list" }))).toBe(true)
    expect(onBack).toHaveBeenCalledOnce()
    expect(back).not.toHaveBeenCalled()
  })
})

describe("PageHeader back", () => {
  beforeEach(() => back.mockClear())

  it("puts the Round Back before the title, linking to its fallback", () => {
    render(<PageHeader title="The Mrisho family" back={{ fallback: "/staff", within: "/staff", cameFromApp: true }} />)
    const link = screen.getByRole("link", { name: "Back" })
    expect(link).toHaveAttribute("href", "/staff")
    expect(click(link)).toBe(true)
    expect(back).toHaveBeenCalledOnce()
  })
})
