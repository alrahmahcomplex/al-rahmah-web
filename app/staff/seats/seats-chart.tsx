"use client"

import type { MouseEvent } from "react"

import { ActionLine, Card, Chart } from "@/components/kit"

import type { SeatsTab } from "../_home/charts"
import { SeatCapsulesPanel, SeatKey } from "../_home/seat-capsules-panel"

// The router scrolls to a #card only when the address changes, so a second
// press of the same class scrolls to it here.
function scrollAgain(event: MouseEvent) {
  const href = (event.target as Element).closest("a")?.getAttribute("href")
  if (href && href === window.location.hash) document.getElementById(href.slice(1))?.scrollIntoView()
}

/** Home's Seats chart at the top of Seats; a class takes you to its card below. */
export function SeatsChart({ tab }: { tab: SeatsTab }) {
  return (
    <Card flat stack className="kit-ch-box" aria-label="Seats by class" onClick={scrollAgain}>
      <Chart>{(mark) => <SeatCapsulesPanel tab={tab} mark={mark} />}</Chart>
      <ActionLine>
        <SeatKey />
        <span />
      </ActionLine>
    </Card>
  )
}
