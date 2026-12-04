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

/** Clicks the link and says whether the click was kept from following it. */
function click(link: HTMLElement, init: MouseEventInit = {}) {
  const event = createEvent.click(link, { button: 0, ...init })
  fireEvent(link, event)
  return event.defaultPrevented
}

describe("BackButton", () => {
  beforeEach(() => back.mockClear())

  it("is a link to its fallback, named Back", () => {
    render(<BackButton fallback="/staff/applicants" />)
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/staff/applicants")
  })

  it("goes back in the tab when the page before is the app's", () => {
    render(<BackButton fallback="/staff/applicants" cameFromApp />)
    expect(click(screen.getByRole("link", { name: "Back" }))).toBe(true)
    expect(back).toHaveBeenCalledOnce()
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
