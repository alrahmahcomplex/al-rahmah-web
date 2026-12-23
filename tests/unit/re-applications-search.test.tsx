// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { startTransition, Suspense, use, useEffect, useState, type ComponentProps } from "react"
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

// The router as Next has it: replace() opens the URL in a transition that
// waits for the server, and a later navigation takes the place of one waiting.
const answers: ((search: ReApplicationSearch) => void)[] = []
let goTo: (search: ReApplicationSearch | Promise<ReApplicationSearch>) => void
const searchOf = (href: string) => parseReApplicationSearch(Object.fromEntries(new URL(href, "http://localhost").searchParams))

function Page({ from, found }: { from: ReApplicationSearch; found: string | null }) {
  const [at, setAt] = useState<ReApplicationSearch | Promise<ReApplicationSearch>>(from)
  useEffect(() => {
    goTo = setAt
  }, [])
  return <ReApplicationTools search={at instanceof Promise ? use(at) : at} found={found} />
}

describe("the box", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    answers.length = 0
    router.replace.mockReset()
    router.replace.mockImplementation(() => goTo(new Promise((resolve) => answers.push(resolve))))
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  const open = (from: Partial<ReApplicationSearch> = {}, found: string | null = null) =>
    render(
      <Suspense>
        <Page from={{ ...NONE, ...from }} found={found} />
      </Suspense>,
    )
  const box = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Search re-applications by name or Admission Number" })
  const type = (value: string) => fireEvent.change(box(), { target: { value } })
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const pill = (name: string) => screen.getByRole("link", { name })
  const asked = () => router.replace.mock.calls.map(([href]) => href)
  // The server answers the last search asked for.
  const answer = () => act(async () => answers.at(-1)!(searchOf(asked().at(-1))))
  // Back, a pill or Clear the search lands.
  const land = (search: Partial<ReApplicationSearch>) => act(async () => startTransition(() => goTo({ ...NONE, ...search })))
  const search = async (text: string) => {
    type(text)
    await wait(250)
    await answer()
  }

  it("asks once, after a pause in the typing, from the first page of the same filter", async () => {
    open({ filter: "reviewed", page: 4 })
    type("zu")
    await wait(200)
    type("zub")
    await wait(200)
    expect(asked()).toEqual([])
    await wait(50)
    expect(router.replace.mock.calls).toEqual([["/staff/re-applications?reviewed=1&q=zub", { scroll: false }]])
  })

  it("keeps what is typed while results are on their way, and a space typed at the end", async () => {
    open()
    type("juma ")
    await wait(250)
    expect(box().value).toBe("juma ")
    await answer()
    expect(box().value).toBe("juma ")

    type("juma a")
    await wait(250)
    type("juma al")
    await answer()
    expect(box().value).toBe("juma al")
    await wait(250)
    expect(asked()).toEqual(["/staff/re-applications?q=juma", "/staff/re-applications?q=juma+a", "/staff/re-applications?q=juma+al"])
    await answer()
    expect(box().value).toBe("juma al")
  })

  it("takes the URL's search when Back or Clear the search changes it, and asks nothing", async () => {
    open()
    await search("juma")
    await land({ q: "" })
    expect(box().value).toBe("")
    await land({ q: "asha" })
    expect(box().value).toBe("asha")
    await wait(1000)
    expect(asked()).toHaveLength(1)
  })

  it("drops letters not asked for yet when Back changes the URL's search, and does not bring them back", async () => {
    open()
    await search("juma")
    await land({ q: "" })
    type("a")
    await wait(100)
    await land({ q: "juma" })
    expect(box().value).toBe("juma")
    await land({ q: "" })
    expect(box().value).toBe("")
    await wait(1000)
    expect(asked()).toHaveLength(1)
  })

  it("lets a pill pressed during the pause go first, then asks for the letters under its filter", async () => {
    open({ q: "juma" })
    type("juma a")
    await wait(100)
    fireEvent.click(pill("Reviewed"))
    await wait(1000)
    expect(asked()).toEqual([])

    await land({ filter: "reviewed", q: "juma" })
    expect(box().value).toBe("juma a")
    await wait(250)
    expect(asked()).toEqual(["/staff/re-applications?reviewed=1&q=juma+a"])
  })

  it("stays on the page for a space more, unless another search is on its way", async () => {
    open()
    await search("juma")
    await land({ q: "", page: 2 })
    type(" ")
    await wait(250)
    expect(box().value).toBe(" ")
    expect(asked()).toHaveLength(1)

    type("a")
    await wait(250)
    type("")
    await wait(250)
    expect(asked().slice(1)).toEqual(["/staff/re-applications?q=a", "/staff/re-applications"])
    await answer()
    expect(box().value).toBe("")
  })

  it("reads out each search's count, the same count again too", async () => {
    const { container } = open({ q: "juma" }, "1 match")
    const region = () => container.querySelector("[aria-live=polite]")!.textContent
    await wait(40)
    expect(region()).toBe("1 match")
    await land({ q: "asha" })
    expect(region()).toBe("")
    await wait(40)
    expect(region()).toBe("1 match")
  })

  it("removes the search from the URL when it is cleared", async () => {
    open({ filter: "reviewed", q: "juma", page: 2 })
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }))
    await wait(250)
    expect(asked()).toEqual(["/staff/re-applications?reviewed=1"])
  })

  it("keeps the search in both pills, the one on its way too", async () => {
    open({ filter: "reviewed", q: "juma", page: 2 })
    expect(pill("Unreviewed").getAttribute("href")).toBe("/staff/re-applications?q=juma")
    expect(pill("Reviewed").getAttribute("href")).toBe("/staff/re-applications?reviewed=1&q=juma")
    expect(pill("Reviewed").getAttribute("aria-current")).toBe("page")
    expect(pill("Unreviewed").getAttribute("aria-current")).toBeNull()
    type("asha")
    await wait(250)
    expect(pill("Unreviewed").getAttribute("href")).toBe("/staff/re-applications?q=asha")
  })
})
