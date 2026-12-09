// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Sheet } from "@/components/kit/sheet"

// A sheet that is saving stays open (#508, step 2): Escape and Close do
// nothing while `busy`, and close it again once the save has ended, also
// after a save that failed. A sheet mounted already open opens a frame
// later, so it gets the same opening animation as any other.

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function setUp(busy: boolean) {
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
  await screen.findByRole("dialog")
  return { onOpenChange, rerender: (saving: boolean) => view.rerender(sheet(saving)) }
}

const escape = () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
const close = () => fireEvent.click(screen.getByRole("button", { name: "Close" }))

describe("Sheet busy", () => {
  it("stays open on Escape and Close while it saves", async () => {
    const { onOpenChange } = await setUp(true)
    escape()
    close()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("closes on Escape and Close once the save has ended or failed", async () => {
    const { onOpenChange, rerender } = await setUp(true)
    escape()
    rerender(false)
    escape()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    onOpenChange.mockClear()
    close()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe("Sheet opening", () => {
  it("waits a frame when it mounts already open, and opens at once when opened later", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    const sheet = (open: boolean) => (
      <Sheet open={open} onOpenChange={() => {}} title="Change date" closeLabel="Close">
        <p>The form</p>
      </Sheet>
    )
    const mountedOpen = render(sheet(true))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(await screen.findByRole("dialog")).toBeTruthy()
    mountedOpen.unmount()

    const later = render(sheet(false))
    expect(screen.queryByRole("dialog")).toBeNull()
    later.rerender(sheet(true))
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("opens at once, in place, when it takes the place of a sheet still on screen", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    const view = (step: string) => (
      <Sheet key={step} open onOpenChange={() => {}} title={step} closeLabel="Close">
        <p>The form</p>
      </Sheet>
    )
    const swapping = render(view("Edit code"))
    expect(await screen.findByRole("dialog", { name: "Edit code" })).toBeTruthy()
    swapping.rerender(view("Delete code?"))
    expect(screen.getByRole("dialog", { name: "Delete code?" })).toBeTruthy()
  })
})
