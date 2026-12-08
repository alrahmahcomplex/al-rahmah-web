import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { SeatCapsules } from "@/components/kit"

// Children over the seats (#590, prototype "Seat Map Build 2" v3 and "Class Over Places" v3).
describe("over the seats", () => {

  it("takes the children over off the partial payers first, then those paid in full, then current students, and stacks them on top", () => {
    render(
      <SeatCapsules
        capsules={[
          { key: "a", name: "A", seats: 40, paid: 10, partial: 2, current: 31, over: 3, empty: null, label: "A", href: "/a" },
          { key: "b", name: "B", seats: 40, paid: 1, partial: 0, current: 42, over: 3, empty: null, label: "B", href: "/b" },
        ]}
      />,
    )
    const parts = (name: string) =>
      [...screen.getByRole("link", { name }).querySelectorAll(".kit-caps-stack > i")].map((i) => [i.getAttribute("data-k"), (i as HTMLElement).style.flexGrow])
    expect(parts("A")).toEqual([["paid", "9"], ["current", "31"], ["over", "3"]])
    expect(parts("B")).toEqual([["current", "40"], ["over", "3"]])
    expect(screen.getByRole("link", { name: "A" }).querySelector(".kit-caps-track")).toHaveAttribute("data-over")
    expect(screen.getByRole("link", { name: "A" })).toHaveTextContent("3 over")
  })
})
