"use client"

import type { MouseEvent } from "react"

import { ActionLine, Card, Chart } from "@/components/kit"

import type { SeatsTab } from "../_home/charts"
import { SeatCapsulesPanel, SeatKey } from "../_home/seat-capsules-panel"

// The router scrolls to a #card only when the address changes, and a press on
// the address it is already on loads the page again. So a second press of the
// same class scrolls here, before the link sees it, and goes no further.
function scrollAgain(event: MouseEvent) {
  // A Ctrl, Cmd, Shift or Alt press opens the link elsewhere; this page stays put.
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const href = (event.target as Element).closest("a")?.getAttribute("href")
  if (!href || href !== window.location.hash) return
  event.preventDefault()
  document.getElementById(href.slice(1))?.scrollIntoView()
}

/** Home's Seats chart at the top of Seats; a class takes you to its card below. */
export function SeatsChart({ tab }: { tab: SeatsTab }) {
  return (
    <Card flat stack className="kit-ch-box" aria-label="Seats by class" onClickCapture={scrollAgain}>
      <Chart>{(mark) => <SeatCapsulesPanel tab={tab} mark={mark} />}</Chart>
      <ActionLine>
        <SeatKey />
        <span />
      </ActionLine>
    </Card>
  )
}
