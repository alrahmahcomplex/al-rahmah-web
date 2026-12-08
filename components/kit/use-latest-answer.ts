"use client"

import { useEffect, useRef, useState } from "react"

import { orLost } from "@/lib/save"

/**
 * A server lookup as the person types (kit inventory #508, step 4). Once `key`
 * has stayed the same for `delay` ms, and `ask` is true, it calls `load`. A
 * slower answer to an earlier key never replaces the answer to the latest
 * one. A request that throws answers `lost`.
 *
 * Returns the answer for the current `key`, or undefined while none has come.
 * The last answer stays with its key: typing back to that key shows it while
 * it is asked again. `load` may change on every render; the
 * call made is the latest render's.
 */
export function useLatestAnswer<T>(key: string, ask: boolean, load: () => Promise<T>, lost: T, delay: number): T | undefined {
  const [answer, setAnswer] = useState<{ key: string; value: T } | null>(null)
  const latest = useRef(key)
  const loader = useRef(load)
  const lostValue = useRef(lost)
  useEffect(() => {
    loader.current = load
    lostValue.current = lost
  })

  useEffect(() => {
    latest.current = key
    if (!ask) return
    const timer = window.setTimeout(async () => {
      const value = await orLost(() => loader.current(), lostValue.current)
      if (latest.current === key) setAnswer({ key, value })
    }, delay)
    return () => window.clearTimeout(timer)
  }, [key, ask, delay])

  return answer && answer.key === key ? answer.value : undefined
}
