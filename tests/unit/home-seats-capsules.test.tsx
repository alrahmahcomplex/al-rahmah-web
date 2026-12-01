import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/staff" }))

import { ChartCard } from "@/app/staff/_home/chart-card"
import { seatsTabOf } from "@/app/staff/_home/charts"

// Home's Seats capsules with current students who have not paid (#581): each
// capsule draws them as their own part of the stack, names them in its
// figures, and the key names their shade.

const tab = seatsTabOf([
  { className: "STD 1", seats: 40, paid: 6, partial: 4, occupied: 25, free: 5, full: false, href: "/staff/seats/2027/std-1" },
  { className: "FORM 1", seats: 30, paid: 2, partial: 0, occupied: 0, free: 28, full: false, href: "/staff/seats/2027/form-1" },
])!

describe("the Seats capsules", () => {
  it("stack the current students on top of the paid seats and name them in the capsule's figures", () => {
    render(<ChartCard tabs={[tab]} years={[2027]} year={2027} current={2027} empty={false} />)
    const std1 = screen.getByRole("link", { name: /^35 of 40, STD 1/ })
    expect(std1).toHaveAccessibleName("35 of 40, STD 1 · 6 paid in full, 4 partial payment, 25 current students, 5 empty")
    const parts = [...std1.querySelectorAll(".kit-caps-stack > i")].map((part) => [part.getAttribute("data-k"), (part as HTMLElement).style.flexGrow])
    expect(parts).toEqual([
      ["paid", "6"],
      ["partial", "4"],
      ["current", "25"],
    ])

    // A class with none draws no such part and does not name them.
    const form1 = screen.getByRole("link", { name: /^2 of 30, FORM 1/ })
    expect(form1).toHaveAccessibleName("2 of 30, FORM 1 · 2 paid in full, 0 partial payment, 28 empty")
    expect(form1.querySelector('[data-k="current"]')).toBeNull()

    expect(within(screen.getByRole("list", { name: "Seats key" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Paid in full",
      "Partial payment",
      "Current students",
      "Over the seats",
      "Empty",
    ])
  })
})

describe("the Seats capsules, children over the seats (#590)", () => {
  it("names the children over, after any empty seats, and shades them on top", () => {
    const over = seatsTabOf([
      { className: "FORM 2", seats: 80, paid: 20, partial: 60, occupied: 0, over: 5, free: 5, full: false, href: "/staff/seats/2027/form-2" },
      { className: "FORM 3", seats: 40, paid: 10, partial: 33, occupied: 0, over: 3, free: 0, full: true, href: "/staff/seats/2027/form-3" },
    ])!
    render(<ChartCard tabs={[over]} years={[2027]} year={2027} current={2027} empty={false} />)
    expect(screen.getByRole("link", { name: /^80 of 80, FORM 2/ })).toHaveAccessibleName(/, 5 empty, 5 over$/)
    const form3 = screen.getByRole("link", { name: /^43 of 40, FORM 3/ })
    expect(form3).toHaveAccessibleName(/, 3 over$/)
    expect(form3).toHaveTextContent("3 over")
    expect(form3).not.toHaveTextContent("Full")
    expect(form3.querySelector('[data-k="over"]')).toHaveStyle({ flexGrow: "3" })
  })
})
