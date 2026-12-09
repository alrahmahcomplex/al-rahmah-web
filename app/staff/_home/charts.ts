import type { ChartPoint } from "@/components/kit"
import type { ApplicationSource, HomeChartCounts } from "@/lib/services/home-charts"
import type { LeadClass } from "@/lib/services/leads"

// Home's chart card (#405), as the owner's chart-card prototype
// (24tWDhYZ28Qs6CsJowG1h9, approved 2026-11-27) draws it: what each tab
// draws, worked out from the counts. No sentence sits over a chart; each
// chart shows its own numbers. A tab with nothing to draw is left out, so no
// tab ever needs words for "none yet".

export type { ChartPoint }

export type ClassesTab = { kind: "classes"; points: ChartPoint[] }
/** All twelve months, January first; the line runs through the first `drawn` of them. */
export type MonthsTab = { kind: "months"; points: ChartPoint[]; drawn: number }
export type StatusTab = { kind: "status"; points: ChartPoint[] }
export type SeatsTab = {
  kind: "seats"
  points: (ChartPoint & { seats: number; full: boolean; paid: number; partial: number; occupied: number; over: number; free: number; href?: string })[]
}
export type SourcesTab = { kind: "sources"; points: (ChartPoint & { percent: number })[]; total: number }
export type ChartTab = ClassesTab | MonthsTab | SeatsTab | SourcesTab | StatusTab

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** Students per class: a column a class, named in full. */
export function classesTab(counts: HomeChartCounts): ClassesTab | null {
  if (counts.total === 0) return null
  return {
    kind: "classes",
    points: counts.classes.map(({ className, count }) => ({
      label: className,
      short: className,
      value: count,
      tip: { number: String(count), words: `${className} · students` },
    })),
  }
}

/**
 * Applications per month of the calendar year, January to December, for
 * the year shown (owner, 2026-11-27). A month counts that month's
 * applications in any calendar year, so a family that came late (September
 * 2026 for 2026) or early still shows, and the months add up to the total.
 * Once the year is over the line runs through all twelve months. While it
 * is still taking applicants it runs from January to this month, drawn
 * lighter, or on to a later month that already has applicants; the months
 * after are left empty.
 */
export function monthsTab(counts: HomeChartCounts, today: string, open: boolean): MonthsTab | null {
  if (counts.total === 0) return null
  const byMonth = Array<number>(12).fill(0)
  for (const row of counts.months) byMonth[Number(row.month.slice(5, 7)) - 1] += row.count
  const now = Number(today.slice(5, 7)) - 1
  const last = byMonth.findLastIndex((count) => count > 0)
  const drawn = open ? Math.max(now, last) + 1 : 12
  const points = MONTHS.map((name, i) => {
    const part = open && i === now
    return {
      label: name,
      short: name.slice(0, 3),
      value: byMonth[i],
      part,
      tip: { number: String(byMonth[i]), words: `${part ? `${name} so far` : name} · applications` },
    }
  })
  return { kind: "months", points, drawn }
}

/**
 * Where the year's applicants are now, a bar a status from Applied at the
 * top to Enrolled and Declined, imported records with the rest.
 */
export function statusTab(counts: HomeChartCounts): StatusTab | null {
  if (counts.total === 0) return null
  return {
    kind: "status",
    points: counts.statuses.map(({ status, count }) => ({
      label: status,
      short: status,
      value: count,
      tip: { number: String(count), words: `${status} · applicants` },
    })),
  }
}

/**
 * One class on the Seats tab: its seats, the children placed in it by how
 * much they paid (in full; part, a Deposit or First instalment), the current
 * students placed in it who have not paid (their seats Occupied), of all
 * those the children over the seats (#590), its free seats, and whether it
 * is full.
 */
export type SeatsTabClass = {
  className: LeadClass
  seats: number
  paid: number
  partial: number
  occupied: number
  over?: number
  free: number
  full: boolean
  href?: string
}

/**
 * The Seats tab from each class's figures, in the order given. The seats
 * filled are the paid, the part-paid and the Occupied; the current students
 * are named in the tooltip only when the class has some.
 */
export function seatsTabOf(rows: readonly SeatsTabClass[]): SeatsTab | null {
  if (rows.length === 0) return null
  return {
    kind: "seats",
    points: rows.map(({ className, seats, paid, partial, occupied, over = 0, free, full, href }) => ({
      label: className,
      short: className,
      value: paid + partial + occupied,
      seats,
      paid,
      partial,
      occupied,
      over,
      free,
      full,
      href,
      tip: {
        number: `${paid + partial + occupied} of ${seats}`,
        words: `${className} · ${paid} paid in full, ${partial} partial payment${occupied > 0 ? `, ${occupied} ${occupied === 1 ? "current student" : "current students"}` : ""}`,
      },
    })),
  }
}

const SOURCE_NAMES: Record<ApplicationSource, { label: string; short: string }> = {
  admission_form: { label: "Admission form", short: "Admission form" },
  agent_code: { label: "Agents’ Discount codes", short: "Agents" },
  promo_code: { label: "Promo codes", short: "Promo codes" },
  walk_in: { label: "Walk-in at the desk", short: "Walk-in" },
}

/** Applications by where they came from: the ring with the total in the middle, and its list. */
export function sourcesTab(counts: HomeChartCounts): SourcesTab | null {
  if (counts.total === 0) return null
  const points = counts.sources.map(({ source, count }) => {
    const percent = Math.round((count / counts.total) * 100)
    return {
      label: SOURCE_NAMES[source].label,
      short: SOURCE_NAMES[source].short,
      value: count,
      percent,
      tip: { number: `${count} · ${percent}%`, words: SOURCE_NAMES[source].label },
    }
  })
  return { kind: "sources", points, total: counts.total }
}
