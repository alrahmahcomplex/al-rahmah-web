"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"

// Leaving a form with unsaved changes asks first (moved from Roles, #508):
// a link in the page or the sidebar, the browser's Back, and another part of
// the page that moves away by itself through `askBeforeLeaving`. Closing or
// reloading the tab gets the browser's own question.

/** Where Back goes: one step back in the browser's history. */
export const LEAVE_BACK = "back"

// A copy of this page's history entry, on top while there are unsaved
// changes, so the browser's Back lands on this same page and asks.
function guardHistory() {
  window.history.pushState(window.history.state, "", window.location.href)
}

type Guard = (to: string) => void

// The guarded form registers here while it has changes.
let guard: Guard | null = null

/**
 * For a part of the page that moves away by itself, such as New role opening
 * the role it made. True when a guarded form took over: it asks, then goes to
 * `to` itself.
 */
export function askBeforeLeaving(to: string): boolean {
  if (!guard) return false
  guard(to)
  return true
}

/**
 * Asks before unsaved changes are left behind, while `dirty`. `leaving` is
 * where the person was going (`LEAVE_BACK` for the browser's Back), or null;
 * show the screen's own question while it is set. `leave(to)` goes there
 * without asking again; clear the form in the same click. `keepEditing()`
 * closes the question.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter()
  const [leaving, setLeaving] = useState<string | null>(null)
  // Set when the person chose to leave, so the history copy stays put.
  const leavingOnPurpose = useRef(false)

  useEffect(() => {
    if (!dirty) return
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return
      const to = new URL(link.href, window.location.href)
      if (to.origin !== window.location.origin) return
      if (to.pathname === window.location.pathname && to.search === window.location.search) return
      event.preventDefault()
      event.stopPropagation()
      setLeaving(to.pathname + to.search + to.hash)
    }
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    // Back left the copy, so this page is still showing: put the copy back
    // at once, so a second Back while the question is open lands here too,
    // and ask.
    const onBack = () => {
      guardHistory()
      setLeaving(LEAVE_BACK)
    }
    leavingOnPurpose.current = false
    const here = window.location.href
    guardHistory()
    document.addEventListener("click", onClick, true)
    window.addEventListener("beforeunload", onUnload)
    window.addEventListener("popstate", onBack)
    guard = setLeaving
    return () => {
      document.removeEventListener("click", onClick, true)
      window.removeEventListener("beforeunload", onUnload)
      window.removeEventListener("popstate", onBack)
      guard = null
      // Nothing waits any more (saved or undone): take the copy back off.
      // The copy is always on top while changes wait; leaving replaces it
      // or steps past it itself, and a move elsewhere (the top bar's search)
      // has already changed the address, so it is left alone.
      if (!leavingOnPurpose.current && window.location.href === here) window.history.back()
    }
  }, [dirty])

  const leave = (to: string) => {
    leavingOnPurpose.current = true
    setLeaving(null)
    // Past the copy and this page's own entry.
    if (to === LEAVE_BACK) window.history.go(-2)
    // The destination takes the copy's place, so Back from it lands here once.
    else router.replace(to)
  }

  const keepEditing = () => setLeaving(null)

  return { leaving, leave, keepEditing }
}
