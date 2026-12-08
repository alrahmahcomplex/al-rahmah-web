// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { scrollStageToTop } from "@/components/kit/stage-scroll"
import { useInBrowser } from "@/components/kit/use-in-browser"
import { useRememberedRows } from "@/components/kit/use-remembered-rows"
import { pageAfter } from "@/lib/list-board"

// The shared list and page behaviours (#508, step 4), which replaced a copy
// in each list.

afterEach(() => {
  document.cookie = "staff-list-rows=; path=/; max-age=0"
  document.body.innerHTML = ""
})

describe("pageAfter", () => {
  it("starts a new search or filter at the first page", () => {
    const search: { q?: string; open?: string | null } = { q: "ali" }
    expect(pageAfter(search, 4)).toBe(1)
  })

  it("keeps the page when a row opens or the sort changes", () => {
    expect(pageAfter({ open: "id-1" }, 4)).toBe(4)
    expect(pageAfter({ open: null }, 4)).toBe(4)
    expect(pageAfter({ sort: { key: "name", dir: "asc" } }, 4)).toBe(4)
  })

  it("goes to the page a change names", () => {
    expect(pageAfter({ page: 2 }, 4)).toBe(2)
    expect(pageAfter({ page: 3, sort: null }, 4)).toBe(3)
  })
})

describe("useRememberedRows", () => {
  it("starts from the rows the page read, then the cookie the browser holds", () => {
    expect(renderHook(() => useRememberedRows(50)).result.current[0]).toBe(50)
    document.cookie = "staff-list-rows=100; path=/"
    expect(renderHook(() => useRememberedRows(50)).result.current[0]).toBe(100)
  })

  it("stores a pick, moves the list, then tells every list on the page", () => {
    const one = renderHook(() => useRememberedRows(50))
    const two = renderHook(() => useRememberedRows(50))
    const show = vi.fn(() => expect(document.cookie).toContain("staff-list-rows=25"))
    act(() => one.result.current[1](25, show))
    expect(show).toHaveBeenCalledTimes(1)
    expect(one.result.current[0]).toBe(25)
    expect(two.result.current[0]).toBe(25)
  })
})

describe("useInBrowser", () => {
  it("is false in the server's HTML and true in the browser", () => {
    function Flag() {
      return useInBrowser() ? "browser" : "server"
    }
    expect(renderToString(<Flag />)).toBe("server")
    expect(renderHook(() => useInBrowser()).result.current).toBe(true)
  })
})

describe("scrollStageToTop", () => {
  it("scrolls the shell's stage to the top, and does nothing without one", () => {
    expect(() => scrollStageToTop()).not.toThrow()
    const stage = document.createElement("div")
    stage.setAttribute("data-stage-scroll", "")
    stage.scrollTo = vi.fn()
    document.body.append(stage)
    scrollStageToTop()
    expect(stage.scrollTo).toHaveBeenCalledWith({ top: 0 })
  })
})
