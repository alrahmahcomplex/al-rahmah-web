"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useEffect } from "react"

/**
 * Brings the element the address's #anchor names into view once the page
 * is drawn: a band on the Fee schedule, a class on Seats, a person on Staff
 * and roles, as the top bar search opens them. The shell puts every new page
 * at the top in its layout phase, before this runs; Next.js scrolls an
 * anchor on the same page itself.
 */
export function ScrollToAnchor({ block = "start" }: { block?: ScrollLogicalPosition }) {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  useEffect(() => {
    let id: string
    try {
      id = decodeURIComponent(window.location.hash.slice(1))
    } catch {
      // A hand-typed anchor that isn't valid encoding names nothing.
      return
    }
    if (!id) return
    const frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block }))
    return () => cancelAnimationFrame(frame)
  }, [pathname, search, block])
  return null
}
