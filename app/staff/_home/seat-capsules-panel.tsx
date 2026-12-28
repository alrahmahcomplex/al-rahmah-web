import { ChartAxis, SeatCapsuleKey, SeatCapsules, spokenTip, type ChartMark } from "@/components/kit"

import type { SeatsTab } from "./charts"

// The Seats chart and its key, drawn by Home's chart card (#405) and at the
// top of Seats.

/** What the Seats capsules' shades mean; Over the seats since #590. */
export function SeatKey() {
  return (
    <SeatCapsuleKey
      label="Seats key"
      items={[
        { kind: "paid", name: "Paid in full" },
        { kind: "partial", name: "Partial payment" },
        { kind: "current", name: "Current students" },
        { kind: "over", name: "Over the seats" },
        { kind: "free", name: "Empty" },
      ]}
    />
  )
}

/**
 * The kit's Seats capsules, one per class; "N empty", a red "Full" or a red
 * "N over" over each (#590). Each is a link when every class has one.
 */
export function SeatCapsulesPanel({ tab, mark }: { tab: SeatsTab; mark: ChartMark }) {
  const opens = tab.points.every((point) => point.href)
  return (
    <SeatCapsules
      capsules={tab.points.map((point) => {
        const words = point.over > 0 ? `${point.free > 0 ? `${point.free} empty, ` : ""}${point.over} over` : point.full ? "Full" : `${point.free} empty`
        return {
          key: point.label,
          name: point.short,
          seats: point.seats,
          paid: point.paid,
          partial: point.partial,
          current: point.occupied,
          over: point.over,
          empty: point.full ? null : point.free,
          href: point.href,
          label: opens ? `${spokenTip(point.tip)}, ${words}` : spokenTip(point.tip),
          attrs: mark(point.label, point.tip),
        }
      })}
      after={<ChartAxis points={tab.points} gap={10} />}
    />
  )
}
