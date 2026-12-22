import { describe, expect, it, vi } from "vitest"

import { countDrafts, createDraftStore, readDrafts } from "@/components/kit/table-drafts"

// The standard table's draft store (spec #794, ticket #795): what a page keeps
// between the first edit and Save, and across a reload of the tab.

function memory() {
  const items = new Map<string, string>()
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

describe("createDraftStore", () => {
  it("keeps each cell's first value and its new one", () => {
    const store = createDraftStore({ storage: null })
    store.set({ id: "a", key: "cls", from: "STD 1", to: "STD 2" })
    store.set({ id: "a", key: "cls", from: "STD 2", to: "STD 3" })
    expect(store.get()).toEqual({ a: { cls: { from: "STD 1", to: "STD 3" } } })
    expect(store.count()).toBe(1)
  })

  it("forgets a change put back to its first value", () => {
    const store = createDraftStore({ storage: null })
    store.set([
      { id: "a", key: "cls", from: "STD 1", to: "STD 2" },
      { id: "a", key: "score", from: null, to: 70 },
    ])
    store.set({ id: "a", key: "cls", from: "STD 2", to: "STD 1" })
    expect(store.get()).toEqual({ a: { score: { from: null, to: 70 } } })
    store.drop("a", "score")
    expect(store.get()).toEqual({})
    expect(store.count()).toBe(0)
  })

  it("keeps an empty cell's first value through a second change", () => {
    const store = createDraftStore({ storage: null })
    store.set({ id: "a", key: "score", from: null, to: 70 })
    store.set({ id: "a", key: "score", from: 70, to: 80 })
    expect(store.get()).toEqual({ a: { score: { from: null, to: 80 } } })
    store.set({ id: "a", key: "score", from: 80, to: 70 })
    expect(store.get()).toEqual({ a: { score: { from: null, to: 70 } } })
    store.set({ id: "a", key: "score", from: 70, to: null })
    expect(store.get()).toEqual({})
  })

  it("counts the changed cells of every row", () => {
    expect(countDrafts({})).toBe(0)
    expect(countDrafts({ a: { cls: { from: "KG 1", to: "KG 2" }, score: { from: null, to: 5 } }, b: { res: { from: null, to: "Passed" } } })).toBe(3)
  })

  it("tells its listeners once a change, and not for nothing", () => {
    const store = createDraftStore({ storage: null })
    const heard = vi.fn()
    const stop = store.subscribe(heard)
    store.set([
      { id: "a", key: "res", from: null, to: "Passed" },
      { id: "a", key: "ivd", from: null, to: "2026-12-22" },
    ])
    expect(heard).toHaveBeenCalledTimes(1)
    const before = store.get()
    store.set({ id: "a", key: "res", from: null, to: "Passed" })
    store.drop("b")
    expect(heard).toHaveBeenCalledTimes(1)
    expect(store.get()).toBe(before)
    stop()
    store.clear()
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("gives the same row object until that row changes", () => {
    const store = createDraftStore({ storage: null })
    store.set({ id: "a", key: "cls", from: "KG 1", to: "KG 2" })
    const row = store.row("a")
    store.set({ id: "b", key: "cls", from: "KG 1", to: "KG 2" })
    expect(store.row("a")).toBe(row)
    store.drop("b")
    expect(store.row("b")).toBeUndefined()
  })

  it("round-trips through the tab's storage and clears it", () => {
    const storage = memory()
    const first = createDraftStore({
      storageKey: "drafts:interviews:2027",
      storage,
    })
    first.set({ id: "a", key: "score", from: 50, to: 55.5 })
    const second = createDraftStore({
      storageKey: "drafts:interviews:2027",
      storage,
    })
    expect(second.get()).toEqual({ a: { score: { from: 50, to: 55.5 } } })
    second.clear()
    expect(storage.items.has("drafts:interviews:2027")).toBe(false)
  })
})

describe("readDrafts", () => {
  it("reads nothing from missing, broken or other-version text", () => {
    expect(readDrafts(null)).toEqual({})
    expect(readDrafts("{not json")).toEqual({})
    expect(readDrafts(JSON.stringify({ v: 2, rows: { a: { cls: { from: "a", to: "b" } } } }))).toEqual({})
  })

  it("drops cells that aren't values or aren't changes", () => {
    const raw = JSON.stringify({
      v: 1,
      rows: {
        a: {
          cls: { from: "KG 1", to: "KG 2" },
          x: { from: {}, to: 1 },
          same: { from: 3, to: 3 },
        },
        b: "nope",
        c: { y: { from: null } },
      },
    })
    expect(readDrafts(raw)).toEqual({
      a: { cls: { from: "KG 1", to: "KG 2" } },
    })
  })
})
