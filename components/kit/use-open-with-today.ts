"use client"

import { useState, useTransition } from "react"

/**
 * A form that opens in place of its button, dated today in Tanzania as the
 * server sees it (kit inventory #508, step 4). `open()` asks `loadToday`;
 * the button shows Opening… while `opening`, and `unopened` is true when the
 * ask failed. `today` is null while the form is closed; `close()` closes it.
 */
export function useOpenWithToday(loadToday: () => Promise<string>) {
  const [today, setToday] = useState<string | null>(null)
  const [unopened, setUnopened] = useState(false)
  const [opening, startOpening] = useTransition()

  function open() {
    setUnopened(false)
    startOpening(async () => {
      try {
        setToday(await loadToday())
      } catch {
        setUnopened(true)
      }
    })
  }

  return { today, opening, unopened, open, close: () => setToday(null) }
}
