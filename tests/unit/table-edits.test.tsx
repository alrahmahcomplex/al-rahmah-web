// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), toast: vi.fn() }))
vi.mock("next/navigation", () => {
  const router = { refresh: mocks.refresh, replace: mocks.replace, push: vi.fn() }
  return { useRouter: () => router }
})
vi.mock("@/components/kit/toast", () => ({ toast: mocks.toast }))
// Loaded at once, so a test needn't wait for the chunk.
vi.mock("next/dynamic", async () => {
  const mode = await import("@/app/staff/_table/table-edit-mode")
  return { default: () => mode.default }
})

import { landSave, type ChangeNote, type EditedRow, type RowAnswer, type SaveAnswer, type TableEditRules } from "@/app/staff/_table/table-edits"
import { useTableEdits, type TableEdits } from "@/app/staff/_table/use-table-edits"
import { StandardTable, type StandardColumn } from "@/components/kit"

// The edit mode every table page shares (#820), on a made-up page: what each
// answer of a save does, whose changes are whose, a reason on its way to the
// save, and the locks of someone who may change only some columns.

type Pupil = { id: string; name: string; room: string; day: string }
const ROWS: Pupil[] = [
  { id: "a", name: "SAMPLE ONE", room: "R1", day: "Monday" },
  { id: "b", name: "SAMPLE TWO", room: "R2", day: "Monday" },
]
const columnsFor = (editable: readonly string[]): StandardColumn<Pupil>[] => [
  { key: "name", label: "Name", type: "text", value: (row) => row.name, width: 100, lockWhy: "Given by the system" },
  { key: "room", label: "Room", type: "text", value: (row) => row.room, width: 100, editable: editable.includes("room") },
  { key: "day", label: "Day", type: "text", value: (row) => row.day, width: 100, editable: editable.includes("day") },
]
const BOTH = columnsFor(["room", "day"])
const ONE = columnsFor(["room"])
const NONE = columnsFor([])

let edits: TableEdits<Pupil>
const save = vi.fn<TableEditRules<Pupil>["save"]>()

function Page({ list = "one", columns = BOTH, rows = ROWS, note = {}, afterEdit }: { list?: string; columns?: StandardColumn<Pupil>[]; rows?: Pupil[]; note?: ChangeNote; afterEdit?: TableEditRules<Pupil>["afterEdit"] }) {
  // eslint-disable-next-line react-hooks/globals -- read by the tests, after each draw
  edits = useTableEdits({ storageKey: `drafts:${list}`, rows, columns, rules: { named: (row) => ({ name: row.name }), beforeCheck: async () => () => note, afterEdit, save, reason: { min: 3 } } })
  return (
    <>
      {edits.panel}
      <StandardTable label="Pupils" columns={columns} rows={rows} rowKey={(row) => row.id} filters={{}} onFilter={() => {}} sort={null} onSort={() => {}} rowLabel={(row) => row.name} listValues={() => []} columnValues={() => []} optionCount={() => 0} today="2026-12-29" empty={null} {...edits.tableProps} />
    </>
  )
}

const change = (id: string, key: "room" | "day", to: string) => ({ id, key, from: ROWS.find((row) => row.id === id)![key], to })
const put = (...changes: ReturnType<typeof change>[]) => act(() => edits.put(changes))
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name })
const saveAll = async (reason?: string) => {
  fireEvent.click(button("Save changes"))
  const check = await screen.findByRole("dialog")
  if (reason) fireEvent.change(within(check).getByRole("textbox", { name: "Reason" }), { target: { value: reason } })
  await act(async () => fireEvent.click(within(check).getByRole("button", { name: /^Save \d/ })))
}
const answers = (...rows: RowAnswer[]): SaveAnswer => ({ ok: true, rows })

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe("a save's answer", () => {
  const sent: EditedRow<Pupil>[] = [
    { row: ROWS[0], changes: { room: { from: "R1", to: "R9" }, day: { from: "Monday", to: "Friday" } } },
    { row: ROWS[1], changes: { room: { from: "R2", to: "R9" } } },
  ]
  it("drops what saved, marks what was refused and keeps what failed for a moment", () => {
    expect(landSave(sent, [{ id: "a", status: "done", cells: { room: "saved", day: { why: "ASHA M. changed this at 10:42." } } }, { id: "b", status: "done", cells: { room: "left" } }])).toMatchObject({
      drop: [{ id: "a", key: "room" }],
      gone: [],
      refused: { a: { day: { why: "ASHA M. changed this at 10:42." } } },
      left: 1,
      toast: "1 change saved. 1 refused. 1 left to save.",
      tone: "info",
    })
  })
  it("a row that is gone leaves with its changes, and one refused whole says why under each cell", () => {
    const landed = landSave(sent, [{ id: "a", status: "refused", why: "Your role can’t make this change." }, { id: "b", status: "gone", say: "SAMPLE TWO is gone." }])
    expect(landed).toMatchObject({ drop: [], gone: ["b"], toast: "0 changes saved. 3 refused. SAMPLE TWO is gone." })
    expect(Object.keys(landed.refused.a)).toEqual(["room", "day"])
  })
  it("a row not reached, and a row or cell it doesn't speak of, stay to save again", () => {
    expect(landSave(sent, [{ id: "a", status: "not_tried" }])).toMatchObject({ drop: [], refused: {}, left: 3 })
    expect(landSave(sent, [{ id: "a", status: "done", cells: { room: "saved" } }])).toMatchObject({ drop: [{ id: "a", key: "room" }], left: 2 })
  })
})

describe("edit mode on a page", () => {
  it("saves the changes, then sends a refused one again only once it is changed again", async () => {
    render(<Page />)
    put(change("a", "room", "R7"), change("b", "room", "R8"))
    save.mockResolvedValueOnce(answers({ id: "a", status: "done", cells: { room: "saved" } }, { id: "b", status: "done", cells: { room: { why: "That room is full." } } }))
    await saveAll()
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith("1 change saved. 1 refused.", { tone: "info" }))
    expect(save.mock.calls[0][0].map(({ row, changes }) => [row.id, changes.room.to])).toEqual([
      ["a", "R7"],
      ["b", "R8"],
    ])
    expect(save.mock.calls[0][1]).toBeNull()
    expect(edits.draftsOf("a")).toBeUndefined()
    expect(button("Save changes").disabled).toBe(true)
    put(change("b", "room", "R6"))
    save.mockResolvedValueOnce(answers({ id: "b", status: "done", cells: { room: "saved" } }))
    await saveAll()
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith("1 change saved.", { tone: "good" }))
  })

  it("keeps each list's changes apart, and gives them back", () => {
    const { rerender } = render(<Page list="year" />)
    put(change("a", "room", "R7"))
    rerender(<Page list="import" rows={[ROWS[1]]} />)
    expect(edits.draftsOf("a")).toBeUndefined()
    rerender(<Page list="year" />)
    expect(edits.draftsOf("a")).toEqual({ room: { from: "R1", to: "R7" } })
  })

  it("gives the save the reason typed, and keeps the check open with it when the save fails", async () => {
    render(<Page note={{ needsReason: true }} />)
    put(change("a", "room", "R7"), change("b", "room", "R8"))
    save.mockResolvedValueOnce({ ok: false, reason: "unavailable" })
    await saveAll("The family asked.")
    expect(save).toHaveBeenLastCalledWith(expect.anything(), "The family asked.")
    const reason = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Reason" }).value
    expect(reason()).toBe("The family asked.")
    // One saved, one not reached: the check stays with what is left.
    save.mockResolvedValueOnce(answers({ id: "a", status: "done", cells: { room: "saved" } }, { id: "b", status: "not_tried" }))
    await act(async () => fireEvent.click(button("Save 2 changes")))
    await waitFor(() => expect(button("Save 1 change").disabled).toBe(false))
    expect(reason()).toBe("The family asked.")
    save.mockResolvedValueOnce(answers({ id: "b", status: "done", cells: { room: "saved" } }))
    await act(async () => fireEvent.click(button("Save 1 change")))
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Reason" })).toBeNull())
    expect(edits.draftsOf("b")).toBeUndefined()
  })

  it("closes the check once the last change left to save leaves the list with its row", async () => {
    const { rerender } = render(<Page note={{ needsReason: true }} />)
    put(change("a", "room", "R7"), change("b", "room", "R8"))
    save.mockResolvedValueOnce(answers({ id: "a", status: "done", cells: { room: "saved" } }, { id: "b", status: "not_tried" }))
    await saveAll("The family asked.")
    await waitFor(() => expect(button("Save 1 change").disabled).toBe(false))
    rerender(<Page note={{ needsReason: true }} rows={[ROWS[0]]} />)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(edits.draftsOf("b")).toBeUndefined()
  })

  it("locks the columns a person may not change, with why, and offers nothing to someone who may change none", () => {
    const { rerender } = render(<Page columns={ONE} />)
    act(() => edits.pencil.onChange(true))
    expect(edits.editing).toBe(true)
    const heading = (name: string) => screen.getAllByRole("columnheader").find((each) => each.textContent?.includes(name))!
    expect(heading("Day").textContent).toContain("You can’t edit this column")
    expect(heading("Name").textContent).toContain("Can’t be edited: Given by the system")
    expect(heading("Room").textContent).not.toMatch(/edit/)
    expect(document.querySelectorAll('[data-ed][data-cell="room"]')).toHaveLength(2)
    expect(document.querySelectorAll('[data-ed]:not([data-cell="room"])')).toHaveLength(0)

    rerender(<Page columns={NONE} />)
    expect(edits.canEdit).toBe(false)
    expect(edits.editing).toBe(false)
  })

  it("tells a change what the cell held until now, a change waiting in it included, so another cell can follow it", () => {
    const held: unknown[] = []
    const afterEdit: TableEditRules<Pupil>["afterEdit"] = (_, key, to, __, was) => {
      held.push([key, was(key), to])
      return []
    }
    render(<Page afterEdit={afterEdit} />)
    act(() => edits.pencil.onChange(true))
    for (const to of ["R7", "R8"]) {
      fireEvent.click(document.querySelector('[data-row="a"] [data-cell="room"]')!)
      const box = screen.getByRole("textbox")
      fireEvent.change(box, { target: { value: to } })
      fireEvent.keyDown(box, { key: "Enter" })
    }
    expect(held).toEqual([["room", { from: "R1", to: "R1" }, "R7"], ["room", { from: "R1", to: "R7" }, "R8"]])
  })

  it("lets go of a kept change to a column the person may no longer change", () => {
    sessionStorage.setItem("drafts:one", JSON.stringify({ v: 1, rows: { a: { room: { from: "R1", to: "R7" }, day: { from: "Monday", to: "Friday" } } } }))
    render(<Page columns={ONE} />)
    expect(edits.editing).toBe(true)
    expect(edits.draftsOf("a")).toEqual({ room: { from: "R1", to: "R7" } })
  })
})
