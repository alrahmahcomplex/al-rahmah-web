// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useLatestAnswer } from "@/components/kit/use-latest-answer"
import { orLost } from "@/lib/save"

// The shared save and lookup behaviours (#508, step 4), which replaced a copy
// in each form.

describe("orLost", () => {
  it("gives the action's answer", async () => {
    await expect(orLost(async () => "saved", "lost")).resolves.toBe("saved")
  })

  it("gives the lost answer when the request throws, before or after it starts", async () => {
    await expect(orLost(async () => Promise.reject(new Error("offline")), "lost")).resolves.toBe("lost")
    await expect(
      orLost(() => {
        throw new Error("no fetch")
      }, "lost"),
    ).resolves.toBe("lost")
  })
})

describe("useLatestAnswer", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  type Props = { key: string; ask: boolean; load: () => Promise<string> }
  const render = (initial: Props) =>
    renderHook(({ key, ask, load }: Props) => useLatestAnswer(key, ask, load, "lost", 300), { initialProps: initial })

  it("asks once the key has stayed for the delay, and gives the answer for that key", async () => {
    const load = vi.fn(async () => "found A")
    const hook = render({ key: "A", ask: true, load })
    expect(hook.result.current).toBeUndefined()
    await act(() => vi.advanceTimersByTimeAsync(299))
    expect(load).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(load).toHaveBeenCalledTimes(1)
    expect(hook.result.current).toBe("found A")
  })

  it("asks only for the key typing paused on", async () => {
    const load = vi.fn(async () => "answer")
    const hook = render({ key: "A", ask: true, load })
    await act(() => vi.advanceTimersByTimeAsync(200))
    hook.rerender({ key: "AB", ask: true, load })
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(load).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("never shows a slower answer to an earlier key", async () => {
    let answerA: (value: string) => void = () => {}
    const slowA = () => new Promise<string>((resolve) => (answerA = resolve))
    const hook = render({ key: "A", ask: true, load: slowA })
    await act(() => vi.advanceTimersByTimeAsync(300))
    hook.rerender({ key: "B", ask: true, load: async () => "found B" })
    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(hook.result.current).toBe("found B")
    await act(async () => answerA("found A"))
    expect(hook.result.current).toBe("found B")
  })

  it("asks nothing while ask is false, and drops an answer on its way", async () => {
    let answerA: (value: string) => void = () => {}
    const load = vi.fn(() => new Promise<string>((resolve) => (answerA = resolve)))
    const hook = render({ key: "A", ask: true, load })
    await act(() => vi.advanceTimersByTimeAsync(300))
    hook.rerender({ key: "", ask: false, load })
    await act(async () => answerA("found A"))
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(load).toHaveBeenCalledTimes(1)
    expect(hook.result.current).toBeUndefined()
  })

  it("answers lost when the request throws", async () => {
    const hook = render({ key: "A", ask: true, load: async () => Promise.reject(new Error("offline")) })
    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(hook.result.current).toBe("lost")
  })

  it("keeps the last answer with its key while that key is asked again", async () => {
    const load = vi.fn(async () => "found A")
    const hook = render({ key: "A", ask: true, load })
    await act(() => vi.advanceTimersByTimeAsync(300))
    hook.rerender({ key: "AB", ask: true, load })
    expect(hook.result.current).toBeUndefined()
    const again = vi.fn(async () => "found A2")
    hook.rerender({ key: "A", ask: true, load: again })
    expect(hook.result.current).toBe("found A")
    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(again).toHaveBeenCalledTimes(1)
    expect(hook.result.current).toBe("found A2")
  })

  it("drops an answer on its way when ask turns false on the same key", async () => {
    let answerA: (value: string) => void = () => {}
    const load = vi.fn(() => new Promise<string>((resolve) => (answerA = resolve)))
    const hook = render({ key: "A", ask: true, load })
    await act(() => vi.advanceTimersByTimeAsync(300))
    hook.rerender({ key: "A", ask: false, load })
    await act(async () => answerA("found A"))
    expect(hook.result.current).toBeUndefined()
    hook.rerender({ key: "A", ask: true, load })
    expect(hook.result.current).toBeUndefined()
  })

  it("keeps waiting through a new load on the same key, and calls the latest one", async () => {
    const first = vi.fn(async () => "first")
    const second = vi.fn(async () => "second")
    const hook = render({ key: "A", ask: true, load: first })
    await act(() => vi.advanceTimersByTimeAsync(200))
    hook.rerender({ key: "A", ask: true, load: second })
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(hook.result.current).toBe("second")
  })
})
