"use client"

import { useState } from "react"

/**
 * A filter's picks as its list shows them, while the page for each pick
 * loads (design/behaviours/lists-and-pages.md). Used on one screen: Reports'
 * panel filters and its Seats year. A pick shows at once,
 * before the page for it arrives, so a second pick made meanwhile builds on
 * the first instead of undoing it. Every pick still on its way is kept,
 * oldest first: a page for an earlier one is passed over, and the page's
 * value takes over again when the latest one arrives, or when a page arrives
 * that no pick asked for (back, forward, a link).
 *
 * `pick` returns false when the value is already shown, as nothing would arrive for it.
 */
export function useLatestPick<T>(arrivedValue: T, keyOf: (value: T) => string): [shown: T, pick: (next: T) => boolean] {
  const [shown, setShown] = useState(arrivedValue)
  const [pending, setPending] = useState<string[]>([])
  const [arrived, setArrived] = useState(keyOf(arrivedValue))
  const key = keyOf(arrivedValue)
  if (key !== arrived) {
    setArrived(key)
    const at = pending.indexOf(key)
    if (at === -1 || at === pending.length - 1) {
      setShown(arrivedValue)
      setPending([])
    } else {
      setPending(pending.slice(at + 1))
    }
  }

  function pick(next: T): boolean {
    if (keyOf(next) === keyOf(shown)) return false
    setShown(next)
    setPending([...pending, keyOf(next)])
    return true
  }

  return [shown, pick]
}
