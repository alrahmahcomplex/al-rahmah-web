"use client"

import { useState } from "react"

import { laterDay, tanzaniaToday } from "@/lib/school-calendar"

/**
 * A sheet whose form starts afresh each time it opens, dated as of that
 * opening (kit inventory #508, step 4). `today` is the server's today when
 * the page was drawn. `start()` sets `openedOn` to the later of that and the
 * browser's today in Tanzania, so a page left open past midnight offers the
 * dates the database accepts, and bumps `opening`, the form's key.
 */
export function useFreshOpen(today: string) {
  const [openedOn, setOpenedOn] = useState(today)
  const [opening, setOpening] = useState(0)

  function start() {
    setOpenedOn(laterDay(today, tanzaniaToday()))
    setOpening((count) => count + 1)
  }

  return { openedOn, opening, start }
}
