"use client"

import { useCallback, useState, type Dispatch, type SetStateAction } from "react"

import { laterDay, tanzaniaToday } from "@/lib/school-calendar"

/**
 * A sheet whose form starts afresh each time it opens (kit inventory #508,
 * step 4). `start()` bumps `opening`, the count of openings. A dated form
 * passes `today`, the server's today when the page was drawn: `start()` then
 * sets `openedOn` to the later of that and the browser's today in Tanzania,
 * so a page left open past midnight offers the dates the database accepts.
 * Without `today`, `openedOn` is empty.
 *
 * The form starts afresh either as a child keyed by `opening`, or with
 * `useFreshState` for each of its values when they live beside state that
 * must outlast the opening, with no child of their own to key.
 */
export function useFreshOpen(today?: string) {
  const [openedOn, setOpenedOn] = useState(today ?? "")
  const [opening, setOpening] = useState(0)

  function start() {
    if (today) setOpenedOn(laterDay(today, tanzaniaToday()))
    setOpening((count) => count + 1)
  }

  return { openedOn, opening, start }
}

/**
 * `useState` for one value of a form that starts afresh: whenever `opening`
 * changes, the value starts again from `initial`. `initial` is read once per
 * opening, so `() => crypto.randomUUID()` gives one request id per opening.
 */
export function useFreshState<T>(opening: number, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const first = () => (typeof initial === "function" ? (initial as () => T)() : initial)
  const [held, setHeld] = useState(() => ({ opening, value: first() }))
  let current = held
  if (held.opening !== opening) {
    // A new opening: start again, during this render, as React resets state when a prop changes.
    current = { opening, value: first() }
    setHeld(current)
  }
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => setHeld((now) => ({ opening: now.opening, value: typeof next === "function" ? (next as (value: T) => T)(now.value) : next })),
    [],
  )
  return [current.value, set]
}
