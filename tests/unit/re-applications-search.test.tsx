// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ReApplicationTools } from "@/app/staff/re-applications/re-application-tools"
import { parseReApplicationSearch, reApplicationsHref, type ReApplicationSearch } from "@/app/staff/re-applications/search-params"

// The search on Re-applications (#726): what the URL holds, and the box that
// writes it. The matching itself is in tests/integration/re-applications.test.ts.

const router = { replace: vi.fn() }
vi.mock("next/link", () => ({
  default: ({ href, className, children, ...props }: ComponentProps<"a">) => (
    <a href={href} className={className} aria-current={props["aria-current"]} onClick={(event) => event.preventDefault()}>
      {children}
    </a>
  ),
}))
vi.mock("next/navigation", () => ({ useRouter: () => router }))

const NONE: ReApplicationSearch = { filter: "unreviewed", q: "", page: 1 }

describe("the URL", () => {
  it("leaves out an empty search, the queue and the first page", () => {
    expect(reApplicationsHref(NONE)).toBe("/staff/re-applications")
    expect(parseReApplicationSearch({ q: "   " })).toEqual(NONE)
  })

  it("carries the search through the filter and the pages", () => {
    const search = parseReApplicationSearch({ q: " zuberi ", reviewed: "1", page: "3" })
    expect(search).toEqual({ filter: "reviewed", q: "zuberi", page: 3 })
    expect(reApplicationsHref(search)).toBe("/staff/re-applications?reviewed=1&q=zuberi&page=3")
    expect(reApplicationsHref(search, { filter: "unreviewed", page: 1 })).toBe("/staff/re-applications?q=zuberi")
    expect(reApplicationsHref(search, { q: "", page: 1 })).toBe("/staff/re-applications?reviewed=1")
  })

  it("brings any characters back as they were typed", () => {
    const q = `50% _a, (b) & "c" #1 + ü`
    const url = new URL(reApplicationsHref({ ...NONE, q }), "http://localhost")
    expect(parseReApplicationSearch(Object.fromEntries(url.searchParams)).q).toBe(q)
  })

  it("takes the first of two searches and cuts a long one", () => {
    expect(parseReApplicationSearch({ q: ["asha", "juma"] }).q).toBe("asha")
    expect(parseReApplicationSearch({ q: "a".repeat(400) }).q).toHaveLength(100)
  })
})

describe("the box", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    router.replace.mockReset()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  const box = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Search re-applications by name or Admission Number" })
  const type = (value: string) => fireEvent.change(box(), { target: { value } })
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
  const pill = (name: string) => screen.getByRole("link", { name })

  it("asks once, after a pause in the typing, from the first page of the same filter", () => {
    render(<ReApplicationTools found={null} search={{ filter: "reviewed", q: "", page: 4 }} />)
    type("zu")
    wait(200)
    type("zub")
    wait(200)
    expect(router.replace).not.toHaveBeenCalled()
    wait(50)
    expect(router.replace.mock.calls).toEqual([["/staff/re-applications?reviewed=1&q=zub", { scroll: false }]])
  })

  it("keeps a space typed at the end, and letters typed before the results arrive", () => {
    const { rerender } = render(<ReApplicationTools found={null} search={NONE} />)
    type("juma ")
    wait(250)
    rerender(<ReApplicationTools found={null} search={{ ...NONE, q: "juma" }} />)
    expect(box().value).toBe("juma ")

    type("juma a")
    wait(250)
    type("juma al")
    rerender(<ReApplicationTools found={null} search={{ ...NONE, q: "juma a" }} />)
    expect(box().value).toBe("juma al")
    wait(250)
    expect(router.replace).toHaveBeenLastCalledWith("/staff/re-applications?q=juma+al", { scroll: false })
  })

  it("takes the URL's search when Back or Clear the search changes it, and asks nothing", () => {
    const { rerender } = render(<ReApplicationTools found={null} search={NONE} />)
    type("juma")
    wait(250)
    rerender(<ReApplicationTools found={null} search={{ ...NONE, q: "juma" }} />)
    router.replace.mockReset()

    rerender(<ReApplicationTools found={null} search={NONE} />)
    expect(box().value).toBe("")
    rerender(<ReApplicationTools found={null} search={{ ...NONE, q: "asha" }} />)
    expect(box().value).toBe("asha")
    wait(1000)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("drops letters not asked for yet when Back changes the URL's search, and does not bring them back", () => {
    const { rerender } = render(<ReApplicationTools found={null} search={{ ...NONE, q: "juma" }} />)
    type("juma a")
    wait(100)
    rerender(<ReApplicationTools found={null} search={{ ...NONE, q: "asha" }} />)
    expect(box().value).toBe("asha")
    rerender(<ReApplicationTools found={null} search={{ ...NONE, q: "juma" }} />)
    expect(box().value).toBe("juma")
    wait(1000)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("lets a pill pressed during the pause go first, then asks for the letters under its filter", () => {
    const { rerender } = render(<ReApplicationTools found={null} search={{ ...NONE, q: "juma" }} />)
    type("juma a")
    wait(100)
    fireEvent.click(pill("Reviewed"))
    wait(1000)
    expect(router.replace).not.toHaveBeenCalled()

    rerender(<ReApplicationTools found={null} search={{ filter: "reviewed", q: "juma", page: 1 }} />)
    expect(box().value).toBe("juma a")
    wait(250)
    expect(router.replace.mock.calls).toEqual([["/staff/re-applications?reviewed=1&q=juma+a", { scroll: false }]])
  })

  it("asks nothing for a space more, unless another search is on its way", () => {
    render(<ReApplicationTools found={null} search={{ ...NONE, q: "juma", page: 3 }} />)
    type("juma ")
    wait(250)
    expect(box().value).toBe("juma ")
    expect(router.replace).not.toHaveBeenCalled()

    type("juma a")
    wait(250)
    type("juma ")
    wait(250)
    expect(router.replace).toHaveBeenLastCalledWith("/staff/re-applications?q=juma", { scroll: false })
  })

  it("reads out each search's count, the same count again too", () => {
    const { rerender, container } = render(<ReApplicationTools found="1 match" search={{ ...NONE, q: "juma" }} />)
    const region = () => container.querySelector("[aria-live=polite]")!.textContent
    wait(40)
    expect(region()).toBe("1 match")
    rerender(<ReApplicationTools found="1 match" search={{ ...NONE, q: "asha" }} />)
    expect(region()).toBe("")
    wait(40)
    expect(region()).toBe("1 match")
  })

  it("removes the search from the URL when it is cleared", () => {
    render(<ReApplicationTools found={null} search={{ filter: "reviewed", q: "juma", page: 2 }} />)
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }))
    wait(250)
    expect(router.replace).toHaveBeenCalledWith("/staff/re-applications?reviewed=1", { scroll: false })
  })

  it("keeps the search in both pills", () => {
    render(<ReApplicationTools found={null} search={{ filter: "reviewed", q: "juma", page: 2 }} />)
    expect(pill("Unreviewed").getAttribute("href")).toBe("/staff/re-applications?q=juma")
    expect(pill("Reviewed").getAttribute("href")).toBe("/staff/re-applications?reviewed=1&q=juma")
    expect(pill("Reviewed").getAttribute("aria-current")).toBe("page")
    expect(pill("Unreviewed").getAttribute("aria-current")).toBeNull()
  })
})
