import type { ClassStreamFigures } from "@/lib/services/dashboard"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"
import type { YearStreams } from "@/lib/services/streams"

import { classHref } from "../seats/seat-map-routes"
import { seatNeeds } from "../seats/stream-rules"
import { seatsTabOf, type SeatsTab } from "./charts"

// Home's seats in streams (#449, prototype v42), from the same reads and the
// same notices as the Seats screen and Reports, so they never disagree.

const sum = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0)

/**
 * One capsule per class with streams, adding its streams up: the children
 * placed in them who paid in full, those who paid part (a Deposit or a
 * First instalment), and the current students who have not paid (#581). A
 * class reads Full only when none of its streams has a free seat, so FORM 1
 * still shows seats while its Girls stream has some.
 */
export function namedSeatsTab(
  classes: readonly ClassStreamFigures[],
  year?: number | null,
  // Where a class takes you: its class page (#581), once the year is known.
  hrefOf: (className: LeadClass) => string | undefined = (className) => (year ? classHref(year, className) : undefined),
): SeatsTab | null {
  return seatsTabOf(
    classes
      .filter((entry) => entry.streams.length > 0)
      .toSorted((a, b) => LEAD_CLASSES.indexOf(a.className) - LEAD_CLASSES.indexOf(b.className))
      .map(({ className, streams }) => {
        const free = sum(streams, (stream) => stream.free)
        return {
          className,
          seats: sum(streams, (stream) => stream.seats),
          paid: sum(streams, (stream) => stream.full),
          partial: sum(streams, (stream) => stream.firstInstalment + stream.deposit),
          occupied: sum(streams, (stream) => stream.occupied),
          // Children over the seats (#590): the capsule's red shade.
          over: sum(streams, (stream) => stream.over),
          free,
          full: free === 0,
          href: hrefOf(className),
        }
      }),
  )
}

/**
 * The Seats shortcut's caption: the class that needs a new stream when
 * exactly one does, for boys or girls when that is its one need, or how many
 * classes do. Null when none does.
 */
export function needCaption(data: YearStreams): string | null {
  const needs = seatNeeds(data.classes, data.requests)
  const classes = [...new Set(needs.map((need) => need.className))]
  if (classes.length === 0) return null
  if (classes.length > 1) return `${classes.length} classes need a new stream`
  const only = needs.length === 1 ? needs[0].need : null
  return `${classes[0]} needs a new stream${only ? ` for ${only.toLowerCase()}` : ""}`
}
