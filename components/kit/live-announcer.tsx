"use client"

import { useCallback, useState } from "react"

// A screen reader hears a change the page makes by itself, such as the next
// question's title (kit inventory #508, step 4). Used by the Admission form and
// Re-applications.

/**
 * `announce(text)` empties the region, then puts the words in 40 ms later,
 * so the same words are read again when they come twice in a row.
 */
export function useAnnouncer(): { announcement: string; announce: (text: string) => void } {
  const [announcement, setAnnouncement] = useState("")
  const announce = useCallback((text: string) => {
    setAnnouncement("")
    window.setTimeout(() => setAnnouncement(text), 40)
  }, [])
  return { announcement, announce }
}

/** The hidden region `useAnnouncer` fills. Put it once in the page, outside parts that come and go. */
export function LiveAnnouncer({ text }: { text: string }) {
  return (
    <p className="sr-only" aria-live="polite">
      {text}
    </p>
  )
}
