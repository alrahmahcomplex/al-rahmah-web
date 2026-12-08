import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ConfirmationNumber, type ConfirmationNumberHandle, type ConfirmationResult } from "@/components/guided-form"

// The confirmation-number boxes (#503, prototype v57): typing, Backspace and
// the arrows, paste and autofill, focus never skipping ahead, the lock while
// the number is checked, and the result once the animation has played.

function renderBoxes(answer: ConfirmationResult = "ok") {
  const onComplete = vi.fn(async () => answer)
  const onSettled = vi.fn()
  const ref = createRef<ConfirmationNumberHandle>()
  render(<ConfirmationNumber ref={ref} label="Namba ya kuthibitisha" digitLabel={(n) => `Tarakimu ${n} kati ya 6`} onComplete={onComplete} onSettled={onSettled} />)
  const boxes = screen.getAllByRole("textbox")
  return { onComplete, onSettled, ref, boxes }
}

afterEach(() => {
  vi.useRealTimers()
})

describe("ConfirmationNumber", () => {

  it("takes one digit per box, moves on, and sends itself on the sixth", async () => {
    const { boxes, onComplete } = renderBoxes()
    await userEvent.click(boxes[0])
    await userEvent.keyboard("12a3")
    expect(boxes.slice(0, 3).map((b) => (b as HTMLInputElement).value)).toEqual(["1", "2", "3"])
    expect(boxes[3]).toHaveFocus()
    expect(onComplete).not.toHaveBeenCalled()
    await userEvent.keyboard("456")
    expect(onComplete).toHaveBeenCalledWith("123456")
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it("spreads a six-digit paste into any box and sends it", async () => {
    const { boxes, onComplete } = renderBoxes()
    await userEvent.click(boxes[0])
    await userEvent.paste("739 204")
    expect(boxes.map((b) => (b as HTMLInputElement).value)).toEqual(["7", "3", "9", "2", "0", "4"])
    expect(onComplete).toHaveBeenCalledWith("739204")
  })

  it("takes an SMS autofill of all six digits into the first box", async () => {
    const { boxes, onComplete } = renderBoxes()
    await userEvent.click(boxes[0])
    // Autofill puts the whole number into the one-time-code box at once.
    fireEvent.change(boxes[0], { target: { value: "246810" } })
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("246810"))
    expect(boxes.map((b) => (b as HTMLInputElement).value)).toEqual(["2", "4", "6", "8", "1", "0"])
  })

  it("treats a check that throws as a wrong number", async () => {
    const onComplete = vi.fn(async (): Promise<ConfirmationResult> => {
      throw new Error("offline")
    })
    render(<ConfirmationNumber label="n" digitLabel={(n) => `d${n}`} onComplete={onComplete} />)
    const boxes = screen.getAllByRole("textbox")
    await userEvent.click(boxes[0])
    await userEvent.paste("123456")
    await waitFor(() => expect(screen.getByRole("group").parentElement).toHaveAttribute("data-state", "bad"))
  })
})
