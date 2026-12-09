// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { focusNextFrame } from "@/components/kit/focus"
import { prefersReducedMotion } from "@/components/kit/reduced-motion"
import { answerAgain } from "@/components/kit/repick"
import { useCountdown } from "@/components/kit/use-countdown"
import { useFreshOpen, useFreshState } from "@/components/kit/use-fresh-open"
import { useLastShown } from "@/components/kit/use-last-shown"
import { useOpenWithToday } from "@/components/kit/use-open-with-today"
import { formatSeconds } from "@/lib/format"
import { laterDay } from "@/lib/school-calendar"

// The shared sheet, focus and timing behaviours (#508, step 4), which
// replaced a copy in each screen.

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.classList.remove("rm")
})

describe("useOpenWithToday", () => {
  it("opens with the server's today, and closes", async () => {
    const hook = renderHook(() => useOpenWithToday(async () => "2026-12-08"))
    expect(hook.result.current.today).toBeNull()
    await act(async () => hook.result.current.open())
    expect(hook.result.current.today).toBe("2026-12-08")
    expect(hook.result.current.unopened).toBe(false)
    act(() => hook.result.current.close())
    expect(hook.result.current.today).toBeNull()
  })

  it("stays closed and says so when the ask fails, and clears that on the next try", async () => {
    let fail = true
    const hook = renderHook(() => useOpenWithToday(async () => (fail ? Promise.reject(new Error("offline")) : "2026-12-08")))
    await act(async () => hook.result.current.open())
    expect(hook.result.current.today).toBeNull()
    expect(hook.result.current.unopened).toBe(true)
    fail = false
    await act(async () => hook.result.current.open())
    expect(hook.result.current.unopened).toBe(false)
    expect(hook.result.current.today).toBe("2026-12-08")
  })
})

describe("useFreshOpen and laterDay", () => {
  it("dates each opening at the later of the server's and the browser's today, with a new key", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-09T08:00:00Z"))
    const hook = renderHook(() => useFreshOpen("2026-12-08"))
    expect(hook.result.current).toMatchObject({ openedOn: "2026-12-08", opening: 0 })
    act(() => hook.result.current.start())
    expect(hook.result.current).toMatchObject({ openedOn: "2026-12-09", opening: 1 })
  })

  it("counts openings without a date when no today is given", () => {
    const hook = renderHook(() => useFreshOpen())
    expect(hook.result.current).toMatchObject({ openedOn: "", opening: 0 })
    act(() => hook.result.current.start())
    expect(hook.result.current).toMatchObject({ openedOn: "", opening: 1 })
  })

  it("useFreshState keeps a value within an opening and starts again on the next", () => {
    let ids = 0
    const hook = renderHook(() => {
      const fresh = useFreshOpen()
      const [note, setNote] = useFreshState(fresh.opening, "")
      const [requestId] = useFreshState(fresh.opening, () => `request-${(ids += 1)}`)
      return { fresh, note, setNote, requestId }
    })
    act(() => hook.result.current.fresh.start())
    const first = hook.result.current.requestId
    act(() => hook.result.current.setNote("typed"))
    hook.rerender()
    expect(hook.result.current).toMatchObject({ note: "typed", requestId: first })
    act(() => hook.result.current.setNote((now) => `${now} more`))
    expect(hook.result.current.note).toBe("typed more")
    act(() => hook.result.current.fresh.start())
    expect(hook.result.current.note).toBe("")
    expect(hook.result.current.requestId).not.toBe(first)
  })

  it("never goes back before the server's today", () => {
    expect(laterDay("2026-12-08", "2026-12-07")).toBe("2026-12-08")
    expect(laterDay("2026-12-08", "2026-12-09")).toBe("2026-12-09")
  })
})

describe("useLastShown", () => {
  it("keeps the last row while the value is null", () => {
    const hook = renderHook(({ value }: { value: string | null }) => useLastShown(value), { initialProps: { value: null as string | null } })
    expect(hook.result.current).toBeNull()
    hook.rerender({ value: "row 1" })
    expect(hook.result.current).toBe("row 1")
    hook.rerender({ value: null })
    expect(hook.result.current).toBe("row 1")
    hook.rerender({ value: "row 2" })
    expect(hook.result.current).toBe("row 2")
  })
})

describe("useCountdown and formatSeconds", () => {
  it("counts whole seconds down from the send, and stops at 0", () => {
    vi.useFakeTimers()
    const sentAt = Date.now()
    const hook = renderHook(() => useCountdown(sentAt, 60))
    expect(hook.result.current).toBe(60)
    act(() => vi.advanceTimersByTime(1000))
    expect(hook.result.current).toBe(59)
    act(() => vi.advanceTimersByTime(60_000))
    expect(hook.result.current).toBe(0)
  })

  it("writes minutes and seconds", () => {
    expect(formatSeconds(60)).toBe("1:00")
    expect(formatSeconds(9)).toBe("0:09")
  })
})

describe("focusNextFrame", () => {
  it("focuses the element on the next frame", () => {
    const button = document.createElement("button")
    document.body.append(button)
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback))
    focusNextFrame({ current: button })
    expect(document.activeElement).not.toBe(button)
    frames[0](0)
    expect(document.activeElement).toBe(button)
    button.remove()
  })
})

describe("answerAgain", () => {
  const radio = (value: string, checked: boolean) => Object.assign(document.createElement("input"), { type: "radio", value, checked })

  it("answers when the chosen option is pressed again, and only then", () => {
    const onPick = vi.fn()
    const again = answerAgain("Boy", onPick)
    again({ target: radio("Girl", true) })
    again({ target: radio("Boy", false) })
    again({ target: document.createElement("div") })
    expect(onPick).not.toHaveBeenCalled()
    again({ target: radio("Boy", true) })
    expect(onPick).toHaveBeenCalledWith("Boy")
  })
})

describe("prefersReducedMotion", () => {
  it("is true for the page's own setting or the system's", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false }) as MediaQueryList))
    expect(prefersReducedMotion()).toBe(false)
    document.documentElement.classList.add("rm")
    expect(prefersReducedMotion()).toBe(true)
    document.documentElement.classList.remove("rm")
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true }) as MediaQueryList))
    expect(prefersReducedMotion()).toBe(true)
  })
})
