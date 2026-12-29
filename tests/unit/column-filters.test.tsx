// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ChoicesPanel } from "@/components/kit/list-tools"
import { StandardTable, type StandardColumn } from "@/components/kit/standard-table"
import { createDraftStore } from "@/components/kit/table-drafts"
import { ChangeView, DateRangePanel, NumberRangePanel } from "@/components/kit/table-filters"
import { ColumnValuePanel } from "@/components/kit/value-list"
import { parseColumnFilter, writeTableAddress, type Range } from "@/lib/table-board"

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

describe("a text column's rows with no value", () => {
  type Row = { id: string; mobile: string | null }
  const rows: Row[] = [
    { id: "a", mobile: "0712 000 401" },
    { id: "b", mobile: null },
  ]
  /** The table with its Mobile filter open. */
  function open(column: Partial<StandardColumn<Row>> = {}) {
    const onFilter = vi.fn()
    render(
      <StandardTable
        label="Agents"
        columns={[{ key: "mobile", type: "text", label: "Mobile", width: 120, value: (row) => row.mobile, ...column }]}
        rows={rows}
        rowKey={(row) => row.id}
        filters={{}}
        onFilter={onFilter}
        sort={null}
        onSort={noop}
        listValues={() => rows.map((row) => row.mobile ?? "")}
        columnValues={() => rows.map((row) => row.mobile ?? "")}
        rowLabel={(row) => row.id}
      />,
    )
    press("Filter by Mobile")
    return onFilter
  }
  const listed = () => screen.getAllByRole("checkbox").map((row) => row.textContent)
  const search = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } })

  it("come first under the cell's own words, which the search finds", () => {
    const onFilter = open({ noneLabel: "No mobile" })
    expect(listed()).toEqual(["Select all", "No mobile", "0712 000 401"])
    search("no mob")
    expect(listed()).toEqual(["No mobile"])
    press("No mobile", "checkbox")
    expect(onFilter).toHaveBeenCalledOnce()
  })

  it("go by the filter's own words when the column has them", () => {
    open({ noneLabel: "–", noneOption: "Not given" })
    expect(screen.getByRole("checkbox", { name: "Not given" })).toBeTruthy()
  })

  it("are a dash a screen reader hears as None, found by a hyphen or a dash", () => {
    open()
    expect(screen.getByRole("checkbox", { name: "None" }).textContent).toContain("–")
    for (const typed of ["-", "–"]) {
      search(typed)
      expect(screen.getAllByRole("checkbox")).toHaveLength(1)
      expect(screen.getByRole("checkbox", { name: "None" })).toBeTruthy()
    }
    search("07")
    expect(listed()).toEqual(["0712 000 401"])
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

describe("a money column's boxes", () => {
  function Fees({ start = null, onRange = noop }: { start?: Range | null; onRange?: (range: Range | null) => void }) {
    const [value, setValue] = useState<Range | null>(start)
    const change = (next: Range | null) => {
      setValue(next)
      onRange(next)
    }
    return <NumberRangePanel label="School fee" value={value} onChange={change} placeholders={["0", "3900000"]} clearLabel="Show every school fee" onDone={noop} column money />
  }
  const from = () => screen.getByLabelText<HTMLInputElement>("School fee, from")
  const to = () => screen.getByLabelText<HTMLInputElement>("School fee, to")
  /** What the browser does with a key: the box's new text with the caret in it, marked "|", then the input event. */
  const key = (box: HTMLInputElement, marked: string, inputType = "insertText") => {
    const caret = marked.indexOf("|")
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, marked.replace("|", ""))
    box.setSelectionRange(caret, caret)
    fireEvent(box, new InputEvent("input", { bubbles: true, inputType }))
    return `${box.value.slice(0, box.selectionStart!)}|${box.value.slice(box.selectionStart!)}`
  }

  it("read as shillings, up to nine digits, and give the page plain digits", () => {
    const onRange = vi.fn()
    render(<Fees onRange={onRange} />)
    expect([from().placeholder, to().placeholder]).toEqual(["TZS 0", "TZS 3,900,000"])
    fireEvent.change(from(), { target: { value: "1900000" } })
    fireEvent.change(to(), { target: { value: "TZS 1,234,567,890" } })
    expect([from().value, to().value]).toEqual(["TZS 1,900,000", "TZS 123,456,789"])
    expect(onRange).toHaveBeenLastCalledWith({ from: "1900000", to: "123456789" })
  })

  it("survive a reload of the address, which keeps plain digits", () => {
    const column = { key: "fee", type: "number" as const, value: () => 0 }
    const params = new URLSearchParams()
    const onRange = (range: Range | null) => writeTableAddress(params, [column], { filters: range ? { fee: { range } } : {}, sort: null })
    const { unmount } = render(<Fees onRange={onRange} />)
    fireEvent.change(from(), { target: { value: "1900000" } })
    fireEvent.change(to(), { target: { value: "3900000" } })
    expect(params.toString()).toBe("fee=1900000..3900000")
    unmount()
    const read = parseColumnFilter(params, column)
    render(<Fees start={read && "range" in read ? read.range : null} />)
    expect([from().value, to().value]).toEqual(["TZS 1,900,000", "TZS 3,900,000"])
  })

  it("show the address's range, and empty at the reset", () => {
    render(<Fees start={{ from: "1000000", to: "3900000" }} />)
    expect([from().value, to().value]).toEqual(["TZS 1,000,000", "TZS 3,900,000"])
    press("Show every school fee")
    expect([from().value, to().value]).toEqual(["", ""])
  })

  it.each([
    ["typing in the middle", "TZS 1,92|00,000", undefined, "TZS 19,2|00,000"],
    ["deleting in the middle", "TZS 1,|00,000", "deleteContentBackward", "TZS 1|00,000"],
    ["deleting a comma backwards goes before it", "TZS 1|900,000", "deleteContentBackward", "TZS 1|,900,000"],
    ["deleting a comma forwards goes after it", "TZS 1|900,000", "deleteContentForward", "TZS 1,|900,000"],
    ["a letter changes nothing", "TZS 1,9x|00,000", undefined, "TZS 1,9|00,000"],
    ["typing at the end", "TZS 1,900,0005|", undefined, "TZS 19,000,005|"],
    ["typing after a lone zero", "TZS 05|", undefined, "TZS 5|"],
    ["deleting the last digit", "TZS |", "deleteContentBackward", "|"],
  ])("keep the caret: %s", (_, typed, inputType, left) => {
    render(<Fees start={{ from: "1900000", to: "" }} />)
    expect(key(from(), typed, inputType)).toBe(left)
  })
})

describe("an overdue date", () => {
  it("goes by the date the cell shows, and never on an empty one", () => {
    const columns: StandardColumn<{ id: string; due: string | null }>[] = [
      { key: "due", type: "date", label: "Due", width: 120, value: (row) => row.due, overdue: (_row, day) => day < "2027-05-20", noneLabel: "None", editable: true },
    ]
    const store = createDraftStore({ storage: null })
    render(
      <StandardTable
        label="Dates due"
        columns={columns}
        rows={[
          { id: "a", due: "2027-05-03" },
          { id: "b", due: "2027-09-06" },
          { id: "c", due: null },
        ]}
        edit={{ store }}
        editing
        rowKey={(row) => row.id}
        filters={{}}
        onFilter={noop}
        sort={null}
        onSort={noop}
        listValues={() => []}
        columnValues={() => []}
        rowLabel={(row) => row.id}
      />,
    )
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["2027-05-03, overdue", "2027-09-06", "None"])
    act(() => store.set([{ id: "a", key: "due", from: "2027-05-03", to: "2027-06-01" }]))
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["2027-06-01, changed", "2027-09-06", "None"])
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
