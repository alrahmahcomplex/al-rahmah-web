// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Sheet } from "@/components/kit/sheet"

// A sheet that is saving stays open (#508, step 2): Escape and Close do
// nothing while `busy`, and close it again once the save has ended, also
// after a save that failed.

afterEach(() => {
  vi.unstubAllGlobals()
})

function setUp(busy: boolean) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const onOpenChange = vi.fn()
  const sheet = (saving: boolean) => (
    <Sheet open onOpenChange={onOpenChange} busy={saving} title="Change date" closeLabel="Close">
      <p>The form</p>
    </Sheet>
  )
  const view = render(sheet(busy))
  return { onOpenChange, rerender: (saving: boolean) => view.rerender(sheet(saving)) }
}

const escape = () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
const close = () => fireEvent.click(screen.getByRole("button", { name: "Close" }))

describe("Sheet busy", () => {
  it("stays open on Escape and Close while it saves", () => {
    const { onOpenChange } = setUp(true)
    escape()
    close()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("closes on Escape and Close once the save has ended or failed", () => {
    const { onOpenChange, rerender } = setUp(true)
    escape()
    rerender(false)
    escape()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    onOpenChange.mockClear()
    close()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
