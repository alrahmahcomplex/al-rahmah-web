import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/staff/reports" }))
vi.mock("@/app/staff/seats/stream-actions", () => ({ openStreamAction: vi.fn(), changeStreamAction: vi.fn(), bringUpAction: vi.fn(), requestStreamAction: vi.fn() }))

import { SeatsByClassPanel } from "@/app/staff/reports/_dashboard/seats-by-class"
import type { ClassStreamFigures, SeatFiguresByClass } from "@/lib/services/dashboard"

// Reports' Seats by class in streams (#449, v42, the owner's Q10):
// one row per stream under its class, a class total with how many wait, and a
// class with no streams as its total alone (lead, 2026-11-19).

const FORM1: ClassStreamFigures = {
  className: "FORM 1",
  streams: [
    { id: "a", label: "A", takes: "Girls", seats: 20, full: 3, firstInstalment: 5, deposit: 4, occupied: 6, free: 2, over: 0 },
    { id: "b", label: "B", takes: "Boys", seats: 20, full: 6, firstInstalment: 10, deposit: 4, occupied: 0, free: 0, over: 0 },
  ],
  full: 9,
  firstInstalment: 15,
  deposit: 9,
  occupied: 6,
  over: 0,
  waiting: 1,
}
const DAYCARE: ClassStreamFigures = { className: "DAY CARE", streams: [], full: 1, firstInstalment: 0, deposit: 2, occupied: 3, over: 0, waiting: 0 }

const named = (classes: ClassStreamFigures[]): SeatFiguresByClass => ({ year: 2027, years: [2027], classes })

const cells = (name: string) =>
  within(screen.getByRole("row", { name: new RegExp(`^${name}`) }))
    .getAllByRole("cell")
    .map((cell) => cell.textContent)

describe("SeatsByClassPanel", () => {
  it("shows a row per stream, the class total with who waits, and a class with no streams as its total", () => {
    render(<SeatsByClassPanel seats={{ ok: true, data: named([DAYCARE, FORM1]) }} canOpenSeats={false} />)
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Stream", "Takes", "Seats", "Full", "First instalment", "Deposit", "Current students", "Empty", "Over"])
    expect(cells("FORM 1 A")).toEqual(["FORM 1 A", "Girls", "20", "3", "5", "4", "6", "2", "–"])
    expect(cells("FORM 1 B")).toEqual(["FORM 1 B", "Boys", "20", "6", "10", "4", "0", "0", "–"])
    expect(cells("FORM 1 total")).toEqual(["FORM 1 total", "1 waiting", "40", "9", "15", "8", "6", "2", "–"])
    expect(cells("DAY CARE total")).toEqual(["DAY CARE total", "", "Seats not set", "1", "0", "2", "3", "–Seats not set", ""])
    expect(screen.queryByRole("row", { name: /^DAY CARE$/ })).not.toBeInTheDocument()
  })
})

// Children over the seats (#590, "Class Over Places" v3): an Over column, red when any;
// an Empty of 0 is red too.
describe("SeatsByClassPanel, children over the seats", () => {
  const FORM2: ClassStreamFigures = {
    className: "FORM 2",
    streams: [
      { id: "c", label: "A", takes: "Boys", seats: 40, full: 10, firstInstalment: 20, deposit: 15, occupied: 0, free: 0, over: 5 },
      { id: "d", label: "B", takes: "Girls", seats: 40, full: 10, firstInstalment: 20, deposit: 5, occupied: 0, free: 5, over: 0 },
    ],
    full: 20,
    firstInstalment: 40,
    deposit: 20,
    occupied: 0,
    over: 5,
    waiting: 0,
  }
  const flagged = (name: string) =>
    within(screen.getByRole("row", { name: new RegExp(`^${name}`) }))
      .getAllByRole("cell")
      .map((cell) => (cell.querySelector('[data-tone="bad"]') ? `red ${cell.textContent}` : cell.textContent))

  it("counts the children over each stream's seats and in the class total, in red", () => {
    render(<SeatsByClassPanel seats={{ ok: true, data: named([FORM2]) }} canOpenSeats={false} />)
    expect(flagged("FORM 2 A")).toEqual(["FORM 2 A", "Boys", "40", "10", "20", "15", "0", "red 0", "red 5"])
    expect(flagged("FORM 2 B")).toEqual(["FORM 2 B", "Girls", "40", "10", "20", "5", "0", "5", "–"])
    expect(flagged("FORM 2 total")).toEqual(["FORM 2 total", "", "80", "20", "40", "20", "0", "5", "red 5"])
  })
})
