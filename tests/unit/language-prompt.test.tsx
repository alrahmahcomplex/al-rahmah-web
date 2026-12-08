import { act, fireEvent, render, screen } from "@testing-library/react"
import type { RefObject } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const stubs = vi.hoisted(() => ({ setLanguage: vi.fn() }))

vi.mock("@/app/actions/language", () => ({ setLanguage: stubs.setLanguage }))

import { LanguagePrompt } from "@/components/brand/language-prompt"

function menuButton(): RefObject<HTMLButtonElement | null> {
  const button = document.createElement("button")
  document.body.appendChild(button)
  return { current: button }
}

const sentLanguages = () => stubs.setLanguage.mock.calls.map(([data]) => (data as FormData).get("lang"))

const flush = () => act(async () => {})
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

beforeEach(() => {
  stubs.setLanguage.mockReset().mockResolvedValue(undefined)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ""
  document.documentElement.style.overflow = ""
})

describe("LanguagePrompt", () => {
  it("stays away when the visitor already has a language cookie", () => {
    render(<LanguagePrompt show={false} language="sw" menuButtonRef={menuButton()} />)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it.each([
    ["Endelea kwa Kiswahili", "sw"],
    ["Continue in English", "en"],
  ])("on %s, sets the cookie to %s and shrinks straight into the menu button, with no confirmation", async (name, lang) => {
    const ref = menuButton()
    render(<LanguagePrompt show language="sw" menuButtonRef={ref} />)

    fireEvent.click(screen.getByRole("button", { name }))
    await flush()

    expect(sentLanguages()).toEqual([lang])
    expect(screen.queryByRole("status")).toBeNull()
    // jsdom has no Element.animate, so the shrink finishes at once.
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(ref.current).toHaveClass("gf-catch")
    expect(document.documentElement.style.overflow).toBe("")
  })

  it("stays open on Escape or a tap outside the card", async () => {
    const { container } = render(<LanguagePrompt show language="sw" menuButtonRef={menuButton()} />)

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    fireEvent.click(container.querySelector(".gf-lp-back")!)
    await wait(1000)

    expect(stubs.setLanguage).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })
})
