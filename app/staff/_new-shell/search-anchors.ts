import type { LeadClass } from "@/lib/services/leads"

// The anchors the top bar search opens a result at (search-view.ts), on the
// pages that hold them. One place, so a link and its target agree.

/** A band's row in a year's Fee schedule: fee-secondary. */
export const feeAnchor = (band: string) => `fee-${band}`

/** A class's card on the Seats page: FORM 1 is seats-form-1. */
export const seatsAnchor = (className: LeadClass) => `seats-${className.toLowerCase().replaceAll(" ", "-")}`

/** A person's row on Staff and roles. */
export const staffAnchor = (id: string) => `staff-${id}`
