// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => {
  const router = { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }
  return { useRouter: () => router }
})
vi.mock("@/components/kit/toast", () => ({ toast: vi.fn() }))
// Loaded at once, so a test needn't wait for the chunk.
vi.mock("next/dynamic", async () => {
  const mode = await import("@/app/staff/_table/table-edit-mode")
  return { default: () => mode.default }
})

import type { CellAnswer, TableEditRules } from "@/app/staff/_table/table-edits"
import { useTableEdits, type TableEdits } from "@/app/staff/_table/use-table-edits"
import type { AgentRow } from "@/app/staff/agents/board"
import { afterEdit, parseCode, TOGETHER } from "@/app/staff/agents/cells"
import { StandardTable, type StandardColumn } from "@/components/kit"

// The code following the name in the table itself (#822), once a save has
// refused them: the real edit mode and table, the Marketing Agents rules, and
// a save that answers what the test says.

const SAVED = { id: "a", fullName: "SALUM HAMISI OMARY", code: "SHO-041", leadCount: 0 } as AgentRow
const COLUMNS: StandardColumn<AgentRow>[] = [
  { key: "agent", label: "Agent", type: "text", value: (row) => row.fullName, width: 100, editable: true },
  { key: "code", label: "Code", type: "text", value: (row) => row.code, width: 100, editable: true, parse: parseCode },
]
const PARTNER = { why: "partner", partner: true } as const
const REFUSED = { why: "refused" } as const

let edits: TableEdits<AgentRow>
let answer: Record<string, CellAnswer>
const RULES: TableEditRules<AgentRow> = {
  afterEdit,
  together: TOGETHER,
  named: (row) => ({ name: row.fullName }),
  save: async () => ({ ok: true, rows: [{ id: "a", status: "done", cells: answer }] }),
}

function Page({ row = SAVED }: { row?: AgentRow }) {
  const rows = [row]
  // eslint-disable-next-line react-hooks/globals -- read by the tests, after each draw
  edits = useTableEdits({ storageKey: "drafts:agents", rows, columns: COLUMNS, rules: RULES })
  return (
    <>
      {edits.panel}
      <StandardTable label="Agents" columns={COLUMNS} rows={rows} rowKey={(each) => each.id} filters={{}} onFilter={() => {}} sort={null} onSort={() => {}} rowLabel={(each) => each.fullName} listValues={() => []} columnValues={() => []} optionCount={() => 0} today="2026-12-29" empty={null} {...edits.tableProps} />
    </>
  )
}

const cell = (key: string) => document.querySelector<HTMLElement>(`[data-row="a"] [data-cell="${key}"]`)!
const red = () => ["agent", "code"].filter((key) => cell(key).hasAttribute("data-wrong"))
const type = (key: string, text: string) => {
  fireEvent.click(cell(key))
  const box = within(cell(key)).getByRole("textbox")
  fireEvent.change(box, { target: { value: text } })
  fireEvent.keyDown(box, { key: "Enter" })
}
const save = async (cells: typeof answer) => {
  answer = cells
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
  const check = await screen.findByRole("dialog")
  await act(async () => fireEvent.click(within(check).getByRole("button", { name: /^Save \d/ })))
}
// Drafts as "from > to", by column.
const waiting = () => Object.fromEntries(Object.entries(edits.draftsOf("a") ?? {}).map(([key, { from, to }]) => [key, `${from} > ${to}`]))
const start = () => {
  const page = render(<Page />)
  act(() => edits.pencil.onChange(true))
  type("agent", "Salum Khamis Omary")
  expect(waiting()).toEqual({ agent: "SALUM HAMISI OMARY > SALUM KHAMIS OMARY", code: "SHO-041 > SKO-041" })
  return page
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe("after a refused save", () => {
  it("a taken code follows the next name, and goes back with the name", async () => {
    start()
    await save({ agent: PARTNER, code: REFUSED })
    expect(red()).toEqual(["agent", "code"])
    type("agent", "Zalum Khamis Omary")
    expect(waiting()).toEqual({ agent: "SALUM HAMISI OMARY > ZALUM KHAMIS OMARY", code: "SHO-041 > ZKO-041" })
    expect(red()).toEqual([])

    await save({ agent: PARTNER, code: REFUSED })
    type("agent", SAVED.fullName)
    expect(waiting()).toEqual({})
    expect(red()).toEqual([])
  })

  it("a code refused with a stale name follows the next name", async () => {
    const page = start()
    await save({ agent: REFUSED, code: PARTNER })
    page.rerender(<Page row={{ ...SAVED, fullName: "SALUM JUMA OMARY" }} />)
    type("agent", "Zalum Khamis Omary")
    expect(waiting()).toEqual({ agent: "SALUM JUMA OMARY > ZALUM KHAMIS OMARY", code: "SHO-041 > ZKO-041" })
    expect(red()).toEqual([])
  })

  it("both stale: the code follows from what the colleague saved, and is no longer red", async () => {
    const page = start()
    await save({ agent: REFUSED, code: REFUSED })
    page.rerender(<Page row={{ ...SAVED, fullName: "SALUM JUMA OMARY", code: "SJO-052" }} />)
    expect(red()).toEqual(["agent", "code"])
    type("agent", "Zalum Khamis Omary")
    expect(waiting()).toEqual({ agent: "SALUM JUMA OMARY > ZALUM KHAMIS OMARY", code: "SJO-052 > ZKO-052" })
    expect(red()).toEqual([])
  })

  it("a code typed by hand stays as typed, and red until it is changed itself", async () => {
    start()
    type("code", "abc123")
    await save({ agent: PARTNER, code: REFUSED })
    type("agent", "Zalum Khamis Omary")
    expect(waiting()).toEqual({ agent: "SALUM HAMISI OMARY > ZALUM KHAMIS OMARY", code: "SHO-041 > ABC-123" })
    expect(red()).toEqual(["code"])
  })

  it("nothing of a change outlives it: after Discard or a save, the code follows from the record", async () => {
    const page = start()
    await save({ agent: PARTNER, code: REFUSED })
    fireEvent.click(screen.getByRole("button", { name: "Discard" }))
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Discard" }))
    expect(waiting()).toEqual({})
    act(() => edits.pencil.onChange(false))
    act(() => edits.pencil.onChange(true))
    type("agent", "Zalum Khamis Omary")
    expect(waiting()).toMatchObject({ code: "SHO-041 > ZKO-041" })

    await save({ agent: "saved", code: "saved" })
    page.rerender(<Page row={{ ...SAVED, fullName: "ZALUM KHAMIS OMARY", code: "ZKO-041" }} />)
    expect(waiting()).toEqual({})
    type("agent", "Salum Khamis Omary")
    expect(waiting()).toEqual({ agent: "ZALUM KHAMIS OMARY > SALUM KHAMIS OMARY", code: "ZKO-041 > SKO-041" })
  })
})

it("emptying a name puts the code back, and the next name brings it again", () => {
  start()
  type("agent", "")
  expect(waiting()).toEqual({ agent: "SALUM HAMISI OMARY > null" })
  type("agent", "Salum Khamis Omary")
  expect(waiting()).toMatchObject({ code: "SHO-041 > SKO-041" })
})
