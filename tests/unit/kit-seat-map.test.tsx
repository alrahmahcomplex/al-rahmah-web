import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { ClassPicture, ClassroomMap, Seat, SeatCapsules, SeatTiles, StreamRow, StreamRows, StreamTable, seatLayout, type SeatInfo } from "@/components/kit"
import { classPictureWords, pictureDay } from "@/lib/class-picture"

// The seat map's kit parts (#581, prototype "Class Seat Map" v23). These
// check what the parts do and say; screenshots in the PR prove the look.

describe("seatLayout", () => {
  it("stands the three standard rooms in the owner's groups, five rows each", () => {
    expect(seatLayout(35)).toEqual({ cols: 7, groups: [2, 3, 2], rows: 5 })
    expect(seatLayout(40)).toEqual({ cols: 8, groups: [2, 2, 2, 2], rows: 5 })
    expect(seatLayout(45)).toEqual({ cols: 9, groups: [3, 3, 3], rows: 5 })
  })

  it("gives any other size seats / 5 columns rounded up, in groups of 2 or 3, and never more than five rows", () => {
    expect(seatLayout(33)).toEqual({ cols: 7, groups: [2, 3, 2], rows: 5 })
    expect(seatLayout(30)).toEqual({ cols: 6, groups: [2, 2, 2], rows: 5 })
    expect(seatLayout(55)).toEqual({ cols: 11, groups: [2, 2, 2, 2, 3], rows: 5 })
    expect(seatLayout(60)).toEqual({ cols: 12, groups: [2, 2, 2, 2, 2, 2], rows: 5 })
    for (let n = 1; n <= 120; n++) {
      const layout = seatLayout(n)
      expect(layout.cols, `${n}`).toBe(Math.ceil(n / 5))
      expect(layout.groups.reduce((a, b) => a + b, 0), `${n}`).toBe(layout.cols)
      if (layout.cols > 3) for (const g of layout.groups) expect([2, 3], `${n}`).toContain(g)
      expect(layout.rows, `${n}`).toBeLessThanOrEqual(5)
      expect(layout.rows * layout.cols, `${n}`).toBeGreaterThanOrEqual(n)
    }
  })

  it("draws no rows for a stream with no seats, and counts a broken number as none", () => {
    expect(seatLayout(0).rows).toBe(0)
    expect(seatLayout(Number.NaN)).toEqual({ cols: 1, groups: [1], rows: 0 })
    expect(seatLayout(33.7)).toEqual(seatLayout(33))
  })
})

describe("Seat", () => {
  it("is a button named by its label, with the number on the desk", () => {
    render(<Seat kind="booked" number="28306" label="Booked, Admission Number 28306" />)
    const seat = screen.getByRole("button", { name: "Booked, Admission Number 28306" })
    expect(seat).toHaveTextContent("28306")
  })

  it("draws the padlock only on a fully paid seat, so Taken and Taken and locked differ", () => {
    render(
      <>
        <Seat kind="taken" number="51922" label="Taken" />
        <Seat kind="taken" number="77140" locked label="Taken, fully paid" />
      </>,
    )
    expect(screen.getByRole("button", { name: "Taken" }).querySelector("[data-padlock]")).toBeNull()
    expect(screen.getByRole("button", { name: "Taken, fully paid" }).querySelector("[data-padlock]")).not.toBeNull()
  })

  it("gives each padlock gradients of its own, so two locked desks never share an id", () => {
    const { container } = render(
      <>
        <Seat kind="taken" number="77140" locked label="One" />
        <Seat kind="taken" number="51922" locked label="Two" />
      </>,
    )
    expectSvgIdsSound(container)
  })
})

describe("ClassroomMap", () => {
  it("draws every desk once, front left first, row by row, and the words under the board", () => {
    const order: number[] = []
    render(
      <ClassroomMap
        seats={33}
        front="Front of the class"
        seat={(i) => {
          order.push(i)
          return <Seat kind="empty" label={`Seat ${i + 1}`} />
        }}
      />,
    )
    expect(order).toEqual(Array.from({ length: 33 }, (_, i) => i))
    expect(screen.getAllByRole("button")).toHaveLength(33)
    expect(screen.getByText("Front of the class")).toBeInTheDocument()
    const rows = [...document.querySelectorAll<HTMLElement>(".kit-room-row")]
    expect(rows).toHaveLength(5)
    // The first row holds the first seven desks in its three groups, 2 | 3 | 2.
    expect([...rows[0].querySelectorAll(".kit-room-group")].map((g) => within(g as HTMLElement).getAllByRole("button").length)).toEqual([2, 3, 2])
    expect(within(rows[0]).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Seat 1", "Seat 2", "Seat 3", "Seat 4", "Seat 5", "Seat 6", "Seat 7"])
    // The last row fills from the left: five desks, then two hidden places.
    const last = [...rows[4].querySelectorAll(".kit-seat")]
    expect(last.map((el) => (el.hasAttribute("data-gap") ? "gap" : el.getAttribute("aria-label")))).toEqual(["Seat 29", "Seat 30", "Seat 31", "Seat 32", "Seat 33", "gap", "gap"])
  })

  it("passes a broken number of seats as none, and a fraction as the whole seats", () => {
    const { rerender } = render(<ClassroomMap seats={Number.NaN} front="Front" seat={(i) => <Seat kind="empty" label={`Seat ${i + 1}`} />} />)
    expect(screen.queryAllByRole("button")).toHaveLength(0)
    // 33.7 lays out as 33, whose last row has two spare places: none of them becomes a desk.
    rerender(<ClassroomMap seats={33.7} front="Front" seat={(i) => <Seat kind="empty" label={`Seat ${i + 1}`} />} />)
    expect(screen.getAllByRole("button")).toHaveLength(33)
  })
})

/** Every id is used once, and every url(#…) points at one that is there. */
function expectSvgIdsSound(root: HTMLElement) {
  const ids = [...root.querySelectorAll("[id]")].map((el) => el.id)
  expect(new Set(ids).size).toBe(ids.length)
  const refs = [...root.querySelectorAll("[style], [filter]")].flatMap((el) =>
    [...`${el.getAttribute("style")} ${el.getAttribute("filter")}`.matchAll(/url\(["']?#([^)"']+)/g)].map((m) => m[1]),
  )
  expect(refs.length).toBeGreaterThan(0)
  for (const ref of refs) expect(ids, ref).toContain(ref)
}

describe("SeatTiles", () => {
  it("lists each kind with its count", () => {
    render(
      <SeatTiles
        label="Kinds of seat"
        tiles={[
          { kind: "empty", name: "Empty", caption: "Nobody holds it.", count: 7 },
          { kind: "taken", locked: true, name: "Taken and locked", caption: "The whole school fee is paid.", count: 9 },
        ]}
      />,
    )
    const items = within(screen.getByRole("list", { name: "Kinds of seat" })).getAllByRole("listitem")
    expect(items.map((item) => item.textContent)).toEqual(["7EmptyNobody holds it.", "9Taken and lockedThe whole school fee is paid."])
  })
})

describe("StreamTable", () => {
  it("lists the streams, each named by a link to its page, with its counts and their words", () => {
    render(
      <StreamTable
        label="FORM 1 streams"
        words={{
          stream: "Stream",
          headings: { seats: "Seats", empty: "Empty", occupied: "Occupied", booked: "Booked", taken: "Taken", locked: "Locked" },
          units: { seats: "seats", empty: "empty", occupied: "occupied", booked: "booked", taken: "taken", locked: "locked" },
        }}
        rows={[{ key: "c", name: "FORM 1 C", href: "/staff/seats/2027/form-1/c", counts: { seats: 40, empty: 7, occupied: 6, booked: 9, taken: 9, locked: 9 } }]}
      />,
    )
    const row = within(screen.getByRole("list", { name: "FORM 1 streams" })).getByRole("listitem")
    expect(within(row).getByRole("link", { name: "FORM 1 C" })).toHaveAttribute("href", "/staff/seats/2027/form-1/c")
    expect(row).toHaveTextContent("40 seats7 empty6 occupied9 booked9 taken9 locked")
  })
})

describe("ClassPicture", () => {
  const seats: SeatInfo[] = [
    { kind: "taken", number: "77140", locked: true },
    { kind: "booked", number: "28306" },
    { kind: "occupied", number: "40719" },
    { kind: "empty" },
  ]

  it("is one picture named for a screen reader, with the Admission Numbers on the desks", () => {
    const words = classPictureWords({ title: "FORM 1 C (Boys)", seats: 4, empty: 1, year: 2027, day: "2026-11-30" }, "en")
    render(<ClassPicture seats={seats} words={words} />)
    const picture = screen.getByRole("img", { name: "FORM 1 C (Boys), 4 seats · 1 empty" })
    for (const number of ["77140", "28306", "40719"]) expect(picture).toHaveTextContent(number)
    expect(picture).toHaveTextContent("AL-RAHMAH SCHOOLS")
    expect(picture).toHaveTextContent("4 seats · 1 empty · As of 30 Nov 2026")
    expect(picture).toHaveTextContent("2027 class seats are filling up fast.")
    expect(picture.querySelectorAll("[data-padlock]")).toHaveLength(2) // the desk's and the key's
    expectSvgIdsSound(picture.parentElement!)
  })

  it("speaks Kiswahili when asked, the closing line naming the year", () => {
    const words = classPictureWords({ title: "KG 2 A", seats: 35, empty: 8, year: 2028, day: "2027-12-01" }, "sw")
    expect(words.line).toBe("Nafasi 35 · 8 ziko wazi · Hadi 1 Desemba 2027")
    expect(words.foot[1]).toBe("Nafasi za madarasa ya 2028 zinajaa haraka.")
    expect(words.key).toEqual(["Wazi", "Mwanafunzi wetu", "Imeshikwa", "Imechukuliwa", "Imelipiwa yote"])
  })

  it("writes the day the way parents read it", () => {
    expect(pictureDay("2026-11-30", "en")).toBe("30 Nov 2026")
    expect(pictureDay("2026-01-05", "sw")).toBe("5 Januari 2026")
  })
})

// Children over the seats (#590, prototype "Seat Map Build 2" v3 and "Class Over Places" v3).
describe("over the seats", () => {
  it("the classroom draws the desks over its seats in an extra back row under the caption, after every seat", () => {
    render(<ClassroomMap seats={40} over={3} overLabel="Over the seats" front="Front" seat={(i) => <Seat kind="booked" number={String(i + 1)} label={`Seat ${i + 1}`} />} />)
    const caption = screen.getByText("Over the seats")
    const seats = screen.getAllByRole("button")
    expect(seats).toHaveLength(43)
    // The 41st to 43rd places come after the caption, in the extra row.
    for (const n of [41, 42, 43]) expect(caption.compareDocumentPosition(screen.getByRole("button", { name: `Seat ${n}` })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(caption.compareDocumentPosition(screen.getByRole("button", { name: "Seat 40" })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it("a classroom with nobody over its seats has no caption", () => {
    render(<ClassroomMap seats={4} over={0} overLabel="Over the seats" front="Front" seat={(i) => <Seat kind="empty" label={`Seat ${i + 1}`} />} />)
    expect(screen.queryByText("Over the seats")).not.toBeInTheDocument()
  })

  it("a stream row opens its stream and says its count", () => {
    render(
      <StreamRows label="FORM 1 streams">
        <StreamRow position={1} name="FORM 1 C" href="/s/c" seats={40} placed={43} count="Over by 3" of="43 of 40" />
      </StreamRows>,
    )
    const row = within(screen.getByRole("list", { name: "FORM 1 streams" })).getByRole("listitem")
    expect(within(row).getByRole("link", { name: "FORM 1 C" })).toHaveAttribute("href", "/s/c")
    expect(row).toHaveTextContent("Over by 3")
    expect(row).toHaveTextContent("43 of 40")
  })

  it("a capsule over its seats says how many are over, and how many seats are empty", () => {
    render(
      <SeatCapsules
        capsules={[
          { key: "a", name: "FORM 1", seats: 130, paid: 40, partial: 86, current: 0, over: 3, empty: 7, label: "FORM 1", href: "/a" },
          { key: "b", name: "STD 2", seats: 40, paid: 40, partial: 0, current: 0, over: 0, empty: null, label: "STD 2", href: "/b" },
        ]}
      />,
    )
    expect(screen.getByRole("link", { name: "FORM 1" })).toHaveTextContent("7 empty 3 over")
    expect(screen.getByRole("link", { name: "STD 2" })).toHaveTextContent("Full")
  })

  it("a class with one stream over and another with room shows both the over shade and the empty space", () => {
    // Streams of 40 seats: 45 placed in one (5 over), 35 in the other (5 empty).
    render(
      <SeatCapsules
        capsules={[{ key: "c", name: "FORM 2", seats: 80, paid: 30, partial: 50, current: 0, over: 5, empty: 5, label: "FORM 2", href: "/c" }]}
      />,
    )
    const capsule = screen.getByRole("link", { name: "FORM 2" })
    expect(capsule).toHaveTextContent("5 empty 5 over")
    const stack = capsule.querySelector(".kit-caps-stack") as HTMLElement
    // 80 children in a room of 85 places: the stack leaves the 5 empty seats showing.
    expect(Number.parseFloat(stack.style.height)).toBeCloseTo((80 / 85) * 100, 1)
    expect(capsule.querySelector('[data-k="over"]')).toHaveStyle({ flexGrow: "5" })
  })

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
