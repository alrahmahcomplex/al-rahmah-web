// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ChoicesPanel } from "@/components/kit/list-tools"
import { ChangeView, DateRangePanel, NumberRangePanel } from "@/components/kit/table-filters"
import { ColumnValuePanel } from "@/components/kit/value-list"
import type { Range } from "@/lib/table-board"

// The filters under a standard table's column names, and Change view (#811).

afterEach(cleanup)

const noop = () => {}
const press = (name: string | RegExp, role = "button") => fireEvent.click(screen.getByRole(role, { name }))
const isOn = (name: string | RegExp) => screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true"

function Choices({ one, start = [] }: { one?: boolean; start?: string[] }) {
  const [value, setValue] = useState<string[]>(start)
  return (
    <ChoicesPanel
      label="Result"
      many
      one={one}
      column
      options={[
        { value: "", label: "No result yet" },
        { value: "Passed", label: "Passed" },
        { value: "Failed", label: "Failed" },
      ]}
      value={value}
      onChange={setValue}
      clearLabel="Show every result"
      onDone={noop}
    />
  )
}

describe("a choice column's rows", () => {
  it("holds one value at a time when the column takes one", () => {
    render(<Choices one start={["Passed"]} />)
    press("Failed")
    expect([isOn("Passed"), isOn("Failed"), isOn("All")]).toEqual([false, true, false])
    press("All")
    expect([isOn("Failed"), isOn("All")]).toEqual([false, true])
  })

  it("keeps All apart from the choice for no value", () => {
    render(<Choices />)
    expect([isOn("All"), isOn("No result yet")]).toEqual([true, false])
    press("No result yet")
    press("Passed")
    expect([isOn("All"), isOn("No result yet"), isOn("Passed")]).toEqual([false, true, true])
  })
})

describe("a text column's list", () => {
  function Names() {
    const [value, setValue] = useState<string[] | null>(null)
    return (
      <ColumnValuePanel
        label="Student"
        values={["ASHA JUMA", "BAKARI ALLY"]}
        value={value}
        onChange={setValue}
        onReset={() => setValue(null)}
        canReset={value !== null}
        clearLabel="Show every student"
        onDone={noop}
      />
    )
  }
  const ticked = (name: string) => screen.getByRole("checkbox", { name }).getAttribute("aria-checked")

  it("unticks and ticks them all, with a dash while some are ticked", () => {
    render(<Names />)
    press("ASHA JUMA", "checkbox")
    expect([ticked("Select all"), ticked("ASHA JUMA"), ticked("BAKARI ALLY")]).toEqual(["mixed", "false", "true"])
    press("Select all", "checkbox")
    expect([ticked("Select all"), ticked("ASHA JUMA")]).toEqual(["true", "true"])
    press("Select all", "checkbox")
    expect([ticked("Select all"), ticked("BAKARI ALLY")]).toEqual(["false", "false"])
  })

  it("narrows to the search, and says when nothing matches", () => {
    render(<Names />)
    const box = screen.getByRole("searchbox")
    fireEvent.change(box, { target: { value: "baka" } })
    expect(screen.getAllByRole("checkbox")).toHaveLength(1)
    fireEvent.change(box, { target: { value: "zz" } })
    expect(screen.getByText(/Nothing in this list matches/)).toBeTruthy()
  })
})

describe("a date column's Today", () => {
  it("picks today and leaves the filter open", () => {
    const onDone = vi.fn()
    const onChange = vi.fn<(range: Range | null) => void>()
    render(<DateRangePanel label="Interviewed" value={null} onChange={onChange} formatDay={(day) => day} onDone={onDone} column={{ today: "2026-12-23" }} />)
    press("Today")
    expect(onChange).toHaveBeenCalledWith({ from: "2026-12-23", to: "2026-12-23" })
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe("a number column's boxes", () => {
  it("take whole numbers only", () => {
    render(<NumberRangePanel label="Score" value={null} onChange={noop} clearLabel="Show every score" onDone={noop} column />)
    const from = screen.getByLabelText("Score, from") as HTMLInputElement
    fireEvent.change(from, { target: { value: "5a0" } })
    expect(from.value).toBe("50")
  })
})

describe("Change view", () => {
  it("shows every column, then hides all but the one always shown", () => {
    const onToggleAll = vi.fn()
    const columns = [{ key: "sn", label: "S/N" }, { key: "student", label: "Student", always: true }, { key: "class", label: "Class" }]
    const view = (hidden: string[]) => (
      <ChangeView columns={columns} hidden={new Set(hidden)} onToggle={noop} onToggleAll={onToggleAll} onReset={noop} isDefault />
    )
    const { rerender } = render(view(["sn"]))
    press("Change view")
    expect(screen.getByRole("checkbox", { name: "Show all columns" }).getAttribute("aria-checked")).toBe("mixed")
    press("Show all columns", "checkbox")
    expect(onToggleAll).toHaveBeenLastCalledWith(true)
    rerender(view([]))
    press("Show all columns", "checkbox")
    expect(onToggleAll).toHaveBeenLastCalledWith(false)
  })
})
