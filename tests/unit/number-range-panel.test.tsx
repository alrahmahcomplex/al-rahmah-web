// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it } from "vitest"

import { NumberRangePanel } from "@/components/kit/table-filters"
import { readRange, type Range } from "@/lib/table-board"

// The From and To boxes on a page that keeps its filters in the address: what
// it reads back is the typed range in order, or nothing while an end can't be read.
function AddressPanel() {
  const [value, setValue] = useState<Range | null>(null)
  return (
    <>
      <NumberRangePanel label="Score" value={value} onChange={(next) => setValue(next && readRange(next))} clearLabel="Show every score" onDone={() => {}} />
      <button type="button" onClick={() => setValue(null)}>
        Clear filters
      </button>
    </>
  )
}

const from = () => screen.getByLabelText("Score, from") as HTMLInputElement
const to = () => screen.getByLabelText("Score, to") as HTMLInputElement
const type = (box: HTMLInputElement, text: string) => fireEvent.change(box, { target: { value: text } })

afterEach(() => {
  document.body.innerHTML = ""
})

describe("NumberRangePanel", () => {
  it("keeps the boxes as typed while the address puts the ends in order", () => {
    render(<AddressPanel />)
    type(from(), "50")
    type(to(), "1")
    expect([from().value, to().value]).toEqual(["50", "1"])
    type(to(), "100")
    expect([from().value, to().value]).toEqual(["50", "100"])
  })

  it("keeps both boxes while an end can't be read", () => {
    render(<AddressPanel />)
    type(from(), "50")
    type(to(), "1e2")
    expect([from().value, to().value]).toEqual(["50", "1e2"])
  })

  it("keeps the reset on while a box holds what the address can't read, and the reset empties both", () => {
    render(<AddressPanel />)
    type(from(), "50")
    type(to(), "1e2")
    const reset = screen.getByRole("button", { name: "Show every score" }) as HTMLButtonElement
    expect(reset.disabled).toBe(false)
    fireEvent.click(reset)
    expect([from().value, to().value]).toEqual(["", ""])
  })

  it("empties the boxes when the filter is cleared from outside", () => {
    render(<AddressPanel />)
    type(from(), "50")
    type(to(), "80")
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }))
    expect([from().value, to().value]).toEqual(["", ""])
  })
})
