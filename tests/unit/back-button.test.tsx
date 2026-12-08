import { createEvent, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { BackButton } from "@/components/kit"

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
  beforeEach(() => {
    back.mockClear()
    Reflect.deleteProperty(window, "navigation")
    sessionStorage.clear()
    vi.restoreAllMocks()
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
})
