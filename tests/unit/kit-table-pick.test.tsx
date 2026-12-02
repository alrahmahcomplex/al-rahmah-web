import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { SelectionBar, Table, type TablePick } from "@/components/kit"

// Ticking table rows and the bar over them (prototype KA76QVeYBjdbNQn6RD63t9, screen 5).

type Row = { id: string; name: string; ready: boolean }
const ROWS: Row[] = [
  { id: "a", name: "ASHA", ready: true },
  { id: "b", name: "BARAKA", ready: false },
  { id: "c", name: "CHIKU", ready: true },
  { id: "d", name: "DAUDI", ready: true },
]

function Picking({ most, onOpen, first = [] }: { most?: number; onOpen?: (row: Row) => void; first?: string[] }) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(first))
  const pick: TablePick<Row> = {
    picked,
    onChange: setPicked,
    can: (row) => row.ready,
    label: (row) => `Select ${row.name}`,
    allLabel: "Select every ready row",
    most,
  }
  return (
    <>
      <p>{[...picked].sort().join(",") || "none"}</p>
      <Table label="Results" rows={ROWS} rowKey={(row) => row.id} columns={[{ header: "Student", cell: (row) => row.name }]} pick={pick} onOpen={onOpen} rowLabel={(row) => row.name} />
    </>
  )
}

describe("Table pick", () => {
  it("gives a box only to rows that can be ticked", () => {
    render(<Picking />)
    expect(screen.getByRole("checkbox", { name: "Select ASHA" })).toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Select BARAKA" })).toBeNull()
  })

  it("ticks a row without opening it, and marks the row", async () => {
    const onOpen = vi.fn()
    render(<Picking onOpen={onOpen} />)
    await userEvent.click(screen.getByRole("checkbox", { name: "Select CHIKU" }))
    expect(screen.getByText("c")).toBeInTheDocument()
    expect(onOpen).not.toHaveBeenCalled()
    expect(screen.getByRole("row", { name: "CHIKU" })).toHaveAttribute("data-picked")
  })

  it("shows some ticked as a dash, and the header box ticks and clears every ready row", async () => {
    render(<Picking first={["a"]} />)
    const all = screen.getByRole("checkbox", { name: "Select every ready row" })
    expect(all).toHaveAttribute("aria-checked", "mixed")
    await userEvent.click(all)
    expect(screen.getByText("a,c,d")).toBeInTheDocument()
    expect(all).toHaveAttribute("aria-checked", "true")
    await userEvent.click(all)
    expect(screen.getByText("none")).toBeInTheDocument()
  })

  it("stops at the most allowed, and the other boxes wait", async () => {
    render(<Picking most={2} />)
    await userEvent.click(screen.getByRole("checkbox", { name: "Select every ready row" }))
    expect(screen.getByText("a,c")).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Select DAUDI" })).toHaveAttribute("aria-disabled", "true")
    // At the most, the dash in the heading clears the rows shown.
    await userEvent.click(screen.getByRole("checkbox", { name: "Select every ready row" }))
    expect(screen.getByText("none")).toBeInTheDocument()
  })
})

describe("SelectionBar", () => {
  it("shows what is ticked with its actions", () => {
    render(
      <SelectionBar actions={<button type="button">Send</button>}>
        <b>2 selected</b> · about 4 SMS
      </SelectionBar>,
    )
    expect(screen.getByText(/about 4 SMS/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("while working, says how far it has got and offers no buttons", () => {
    render(
      <SelectionBar actions={<button type="button">Send</button>} progress={{ done: 2, total: 6 }}>
        Sending 2 of 6…
      </SelectionBar>,
    )
    expect(screen.getByRole("status")).toHaveTextContent("Sending 2 of 6…")
    expect(screen.getByRole("progressbar", { name: "2 of 6 done" })).toHaveAttribute("aria-valuenow", "2")
    expect(screen.queryByRole("button")).toBeNull()
  })
})
