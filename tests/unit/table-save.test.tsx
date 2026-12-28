// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SaveCheck, type SaveCheckRow } from "@/components/kit/table-save"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, "getAnimations")
})

const rows = (needsReason?: boolean): SaveCheckRow[] => [
  { id: "a", name: "ZUHURA SALIM MRISHO", changes: [{ label: "Follow-up", from: "28 Dec 2026", to: "4 Jan 2027", needsReason }] },
  { id: "b", name: "ELIA JUMA NYONI", changes: [{ label: "Assignee", from: "ASHA M.", to: "JUMA K." }] },
]

const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save 2 changes" })
const box = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: "Reason" })
const type = (value: string) => fireEvent.change(box()!, { target: { value } })

describe("the Save check's Reason box", () => {
  it("is not there when no change needs a reason, and the save gets none", () => {
    const onSave = vi.fn()
    render(<SaveCheck open rows={rows()} onSave={onSave} onBack={() => {}} />)
    expect(box()).toBeNull()
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledExactlyOnceWith(null)
  })

  it("keeps Save off until a reason is written, then gives it to the save", () => {
    const onSave = vi.fn()
    render(<SaveCheck open rows={rows(true)} onSave={onSave} onBack={() => {}} />)
    expect(saveButton().disabled).toBe(true)
    type("   ")
    expect(saveButton().disabled).toBe(true)
    type("  The family is travelling. ")
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledExactlyOnceWith("The family is travelling.")
    type("")
    expect(saveButton().disabled).toBe(true)
  })

  it("waits for as many characters as the page asks for", () => {
    render(<SaveCheck open rows={rows(true)} reasonMin={3} onSave={() => {}} onBack={() => {}} />)
    type(" ab ")
    expect(saveButton().disabled).toBe(true)
    type("abc")
    expect(saveButton().disabled).toBe(false)
  })

  it("is empty when the check opens again", () => {
    const check = (open: boolean) => <SaveCheck open={open} rows={rows(true)} onSave={() => {}} onBack={() => {}} />
    const { rerender } = render(check(true))
    type("The family is travelling.")
    rerender(check(false))
    rerender(check(true))
    expect(box()!.value).toBe("")
  })
})

describe("the Save check while it fades out", () => {
  // The dialog stays in the page for as long as its closing motion runs; here it never ends.
  const fading = () => Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [{ finished: new Promise(() => {}) }] })

  it.each([
    ["a reason", true],
    ["no reason", undefined],
  ])("doesn't save a second time (%s)", (_, needsReason) => {
    fading()
    const onSave = vi.fn()
    const check = (open: boolean) => <SaveCheck open={open} rows={rows(needsReason)} onSave={onSave} onBack={() => {}} />
    const { rerender } = render(check(true))
    if (needsReason) type("The family is travelling.")
    const save = saveButton()
    fireEvent.click(save)
    rerender(check(false))
    expect(save.isConnected).toBe(true)
    fireEvent.click(save)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it("is empty when it opens again before it has gone", () => {
    fading()
    const check = (open: boolean) => <SaveCheck open={open} rows={rows(true)} onSave={() => {}} onBack={() => {}} />
    const { rerender } = render(check(true))
    type("The family is travelling.")
    const before = box()!
    rerender(check(false))
    expect(before.isConnected).toBe(true)
    rerender(check(true))
    expect(box()!.value).toBe("")
    expect(saveButton().disabled).toBe(true)
  })
})

describe("the Save check and the on-screen keyboard", () => {
  // Where the dialog then stands is CSS, which jsdom doesn't lay out; this is what the CSS is given.
  function screenOf(view: { height: number; offsetTop?: number; scale?: number }) {
    const viewport = Object.assign(new EventTarget(), { offsetTop: 0, scale: 1, ...view })
    vi.stubGlobal("innerHeight", 768)
    vi.stubGlobal("visualViewport", viewport)
    return (next: Partial<typeof view>) => act(() => (Object.assign(viewport, next), void viewport.dispatchEvent(new Event("resize"))))
  }
  const given = () => {
    const { style } = screen.getByRole("dialog")
    return [style.getPropertyValue("--kit-kb"), style.getPropertyValue("--kit-vvh")]
  }

  it("is given the height left while the keyboard is open, and nothing without it", () => {
    const resize = screenOf({ height: 768 })
    render(<SaveCheck open rows={rows(true)} onSave={() => {}} onBack={() => {}} />)
    expect(given()).toEqual(["", ""])
    resize({ height: 400, offsetTop: 100 })
    expect(given()).toEqual(["268px", "400px"])
    resize({ height: 768, offsetTop: 0 })
    expect(given()).toEqual(["", ""])
  })

  it("stays as it is when the page is only zoomed in, or no box can bring a keyboard", () => {
    const resize = screenOf({ height: 384, scale: 2 })
    const { rerender } = render(<SaveCheck open rows={rows(true)} onSave={() => {}} onBack={() => {}} />)
    expect(given()).toEqual(["", ""])
    rerender(<SaveCheck open rows={rows()} onSave={() => {}} onBack={() => {}} />)
    resize({ height: 400, scale: 1 })
    expect(given()).toEqual(["", ""])
  })
})
