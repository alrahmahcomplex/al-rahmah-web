// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useEffect, useState, useSyncExternalStore } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The address as Next.js gives it: read again after each replaceState.
const address = vi.hoisted(() => ({ told: new Set<() => void>() }))
vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (listener) => {
        address.told.add(listener)
        return () => address.told.delete(listener)
      },
      () => window.location.search,
    )
    return new URLSearchParams(search)
  },
}))

import { seenRows } from "@/app/staff/_table/seen-rows"
import { TableMore } from "@/app/staff/_table/table-more"
import { useTableList, useTableState, type TableList } from "@/app/staff/_table/use-table-page"
import type { StandardColumn } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import { tableQuery } from "@/lib/table-page"

import { CONTACTS, CONTACTS_TABLE, type Contact } from "../support/contacts-table"

// The list wiring every table page shares (#815), on a made-up page: Change
// view, the Filter menu, the pages and the More menu.

const COLUMNS: StandardColumn<Contact>[] = CONTACTS_TABLE.columns.map((column) => ({ ...column, width: 100 }))
const href = (state: Parameters<typeof tableQuery>[1]) => `/contacts?${tableQuery(CONTACTS_TABLE, state, null)}`
const BATCHES = ["a", "b"].map((value) => ({ value, label: `Batch ${value}` }))

let list: TableList<Contact, StandardColumn<Contact>>
const seen = (drawn: typeof list) => {
  list = drawn
}
const discount = vi.fn()

// `holds` is what the server knows the person holds; `permissions` is what the page passes on.
function Page({ keep, permissions, holds = permissions ?? [] }: { keep?: (row: Contact) => boolean; permissions?: Permission[]; holds?: Permission[] }) {
  const [rows] = useState(() => seenRows(CONTACTS_TABLE, { permissions: holds }, CONTACTS))
  const at = useTableState(CONTACTS_TABLE, { savedRows: 50, href, permissions })
  const batch = { key: "batch", label: "Batch", options: BATCHES, value: at.state.own.batch ?? "", onChange: (value: string) => at.set({ own: value ? { batch: value } : {} }) }
  const drawn = useTableList({ at, columns: COLUMNS, rows, savedView: undefined, keep, pageGroups: [batch] })
  useEffect(() => seen(drawn))
  return (
    <TableMore
      table={CONTACTS_TABLE}
      rows={rows}
      state={at.state}
      shown={drawn.drawn.map((column) => column.key)}
      permissions={permissions}
      items={["export", "print", { icon: "discounts", label: "Change the standard discount", onClick: discount }]}
      exportPath="/contacts/export"
      printAction={async () => ({ ok: false, message: "" })}
    />
  )
}

const names = () => list.shown.map((row) => row.name)
const open = (query: string) => window.history.replaceState(null, "", `/contacts${query}`)
const query = () => new URLSearchParams(window.location.search)

beforeEach(() => {
  open("")
  const replace = window.history.replaceState.bind(window.history)
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replace(...args)
    address.told.forEach((listener) => listener())
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.cookie = "staff-list-view-contacts=; path=/; max-age=0"
})

describe("the list", () => {
  it("builds the Filter menu from the choice columns on show, then the page's own groups, and clears both", () => {
    open("?name=SAMPLE+ONE&name=SAMPLE+TWO")
    render(<Page />)
    expect(list.filterMenu.groups.map((group) => group.key)).toEqual(["status", "batch"])
    act(() => (list.filterMenu.groups[0].onChange as (value: string[]) => void)(["Active"]))
    act(() => (list.filterMenu.groups[1].onChange as (value: string) => void)("a"))
    expect(names()).toEqual(["SAMPLE ONE"])
    expect(list.on).toEqual(["Batch a", "Name: 2 values", "Active"])
    // The menu's own Clear leaves a column's filter that isn't in the menu.
    act(() => list.filterMenu.onClear())
    expect(names()).toEqual(["SAMPLE ONE", "SAMPLE TWO"])
    act(() => list.clearFilters())
    expect(names()).toHaveLength(3)
    act(() => list.changeView.onToggle("status", false))
    expect(list.filterMenu.groups.map((group) => group.key)).toEqual(["batch"])
  })

  it("takes a hidden column's filter and sort with it, starts at page 1, and puts everything back with Default view", () => {
    open("?status=Active&sort=status&dir=asc&page=2")
    render(<Page />)
    act(() => list.changeView.onToggle("status", false))
    expect([query().get("status"), query().get("sort"), query().get("page")]).toEqual([null, null, null])
    expect(list.drawn.map((column) => column.key)).toEqual(["name", "phone", "paid"])
    expect(list.changeView.isDefault).toBe(false)
    act(() => list.changeView.onToggleAll(false))
    expect(list.drawn.map((column) => column.key)).toEqual(["name"])
    act(() => list.tableProps.arrange!.onWidth("name", 300))
    act(() => list.changeView.onReset())
    expect(list.drawn).toHaveLength(4)
    expect(list.tableProps.arrange!.widths).toEqual({})
    expect(list.changeView.isDefault).toBe(true)
  })

  it("holds a row the page keeps, whatever the filters say", () => {
    open("?status=Active")
    render(<Page keep={(row) => row.status === "Retired"} />)
    expect(names()).toEqual(["SAMPLE ONE", "SAMPLE THREE", "SAMPLE TWO"])
    expect(list.matchWords).toBe("3 matches")
  })
})

describe("a column that needs a permission to be seen", () => {
  const MAY: Permission[] = ["leads.edit"]
  const MAY_NOT: Permission[] = ["leads.view"]
  const drawn = () => list.drawn.map((column) => column.key)

  it("is a column like any other for someone who holds it", () => {
    open("?guardian=%2B255600000001")
    render(<Page permissions={MAY} />)
    expect([drawn(), names(), list.on]).toEqual([["name", "phone", "guardian", "paid", "status"], ["SAMPLE THREE"], ["Guardian: +255600000001"]])
  })

  it.each([["without it", MAY_NOT], ["when the page forgets to say", undefined]])("doesn't exist %s: no column, filter, sort, search or value", (_, permissions) => {
    open("?guardian=%2B255600000001&sort=guardian&dir=desc")
    const { unmount } = render(<Page permissions={permissions} />)
    expect(drawn()).toEqual(["name", "phone", "paid", "status"])
    expect(list.changeView.columns.map((column) => column.key)).toEqual(["name", "phone", "paid", "status"])
    expect([names(), list.on, list.matchWords, list.tableProps.sort, list.tableProps.filters]).toEqual([["SAMPLE ONE", "SAMPLE THREE", "SAMPLE TWO"], [], "", null, {}])
    expect(JSON.stringify([list.shown, list.tableProps.rows, list.tableProps.allRows])).not.toContain("2556")
    // The next change to the address leaves the guess out of it.
    act(() => list.tableProps.onSort("name"))
    expect([query().get("sort"), query().get("guardian")]).toEqual(["name", null])
    unmount()
    open("?q=255600000001")
    render(<Page permissions={permissions} />)
    expect([names(), list.matchWords]).toEqual([[], "0 matches"])
  })
})

describe("the rows", () => {
  it("are the server's or nothing: rows as the page read them don't typecheck", () => {
    type ListRows = Parameters<typeof useTableList<Contact, StandardColumn<Contact>>>[0]["rows"]
    type MoreRows = Parameters<typeof TableMore<Contact>>[0]["rows"]
    // The typecheck is the test: it fails here if either ever takes plain rows.
    // @ts-expect-error plain rows for the list
    const forList: ListRows = CONTACTS
    // @ts-expect-error plain rows for the More button
    const forMore: MoreRows = CONTACTS
    const made = seenRows(CONTACTS_TABLE, { permissions: [] }, CONTACTS) satisfies ListRows & MoreRows
    expect([forList, forMore].every((rows) => rows.some((row) => row.guardian))).toBe(true)
    expect(made.map((row) => row.guardian)).toEqual([null, null, null])
  })
})

describe("the More menu", () => {
  it("holds the page's items in its order, and counts only the columns the person may take out", async () => {
    open("?status=Active")
    render(<Page />)
    fireEvent.click(screen.getByLabelText("More actions"))
    await screen.findByText("Export")
    const items = [...document.querySelectorAll(".kit-pop button")].map((button) => button.textContent)
    // The last is the menu's own Close, for a screen reader.
    expect(items.filter(Boolean)).toEqual(["Export", "Print", "Change the standard discount", "Close"])
    fireEvent.click(screen.getByText("Change the standard discount"))
    expect(discount).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText("More actions"))
    fireEvent.click(await screen.findByText("Export"))
    // The phone needs leads.export, which this person doesn't hold.
    await screen.findByText("Export contacts")
    const sheet = document.querySelector('[role="dialog"]')!
    expect(sheet.textContent).toContain("3 columns · 2 rows")
    expect(sheet.textContent).toContain("3 columns · 3 rows")
    expect(sheet.textContent).not.toContain("4 columns")
  })
})
