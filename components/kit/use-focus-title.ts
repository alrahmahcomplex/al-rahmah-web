"use client"

import { useEffect, type RefObject } from "react"

/**
 * Focuses the finished title inside `ref` once it shows, so it is read out
 * when a form gives way to a `FinishedState` used on its own (`GuidedTask`
 * does this itself). Used on one screen: Import agents' result.
 */
export function useFocusFinishedTitle(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>(".kit-done-title")?.focus()
  }, [ref])
}
