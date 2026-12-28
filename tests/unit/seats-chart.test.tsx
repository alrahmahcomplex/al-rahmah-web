// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { seatsTabOf } from "@/app/staff/_home/charts"
import { SeatsChart } from "@/app/staff/seats/seats-chart"

afterEach(() => {
  cleanup()
  window.location.hash = ""
  document.body.innerHTML = ""
})

describe("the Seats chart on Seats", () => {
  const tab = seatsTabOf([{ className: "KG 1", seats: 10, paid: 0, partial: 0, occupied: 0, free: 10, full: false, href: "#seats-kg-1" }])!

  function card() {
    const scrolled = vi.fn()
    const element = document.body.appendChild(Object.assign(document.createElement("div"), { id: "seats-kg-1" }))
    element.scrollIntoView = scrolled
    render(<SeatsChart tab={tab} />)
    return scrolled
  }

  // The router scrolls only when the address changes.
  it("scrolls to the card again when the address already names it", () => {
    const scrolled = card()
    window.location.hash = "#seats-kg-1"
    // Prevented, so the link does not load the page again.
    expect(fireEvent.click(screen.getByRole("link", { name: /KG 1/ }))).toBe(false)
    expect(scrolled).toHaveBeenCalledOnce()
  })

  it("stays put on a press that opens the card in another tab", () => {
    const scrolled = card()
    window.location.hash = "#seats-kg-1"
    for (const key of ["ctrlKey", "metaKey", "shiftKey"]) fireEvent.click(screen.getByRole("link", { name: /KG 1/ }), { [key]: true })
    expect(scrolled).not.toHaveBeenCalled()
  })

  it("leaves the first press to the router", () => {
    const scrolled = card()
    fireEvent.click(screen.getByRole("link", { name: /KG 1/ }))
    expect(scrolled).not.toHaveBeenCalled()
  })
})
