"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useId, useState } from "react"

import { ActionLine, BarList, Card, Chart, ChartEmpty, ColumnChart, LineChart, RingChart, Select, TabSwitch } from "@/components/kit"

import type { ChartTab } from "./charts"
import "./chart.css"
import { SeatCapsulesPanel, SeatKey } from "./seat-capsules-panel"

const TAB_NAMES: Record<ChartTab["kind"], string> = { classes: "Classes", months: "Months", seats: "Seats", sources: "Sources", status: "Status" }

/**
 * Home's chart card (#405), as the owner's chart-card prototype
 * (24tWDhYZ28Qs6CsJowG1h9) draws it: the sliding-track tabs across the top,
 * Sources first, one chart each in one indigo hue, and along the bottom the
 * Seats key (on Seats) and the admission-year list (#518), which picks the
 * year every tab counts, Seats included (#605). The card fills its place in
 * Home's grid, so the chart takes the room left over. A mark whose number
 * the chart does not print shows it in a tooltip on hover and on keyboard
 * focus: the number in bold, what it is underneath.
 */
export function ChartCard({
  tabs,
  years,
  year,
  current,
  empty,
}: {
  tabs: ChartTab[]
  years: number[]
  year: number
  current: number
  /** The year picked has no applicant yet: said over the year list. */
  empty: boolean
}) {
  const [picked, setPicked] = useState<ChartTab["kind"] | undefined>(tabs[0]?.kind)
  // The tab shown, in the track and for the key below it: the first when the
  // year picked has no such tab.
  const active = (tabs.find((tab) => tab.kind === picked) ?? tabs[0])?.kind
  return (
    <Card flat stack className="hm-chart kit-ch-box" aria-label="Charts">
      {tabs.length > 0 && (
        <TabSwitch
          label="Charts"
          fill
          compact
          value={active}
          onChange={setPicked}
          tabs={tabs.map((tab) => ({ value: tab.kind, label: TAB_NAMES[tab.kind], panel: <ChartPanel key={tab.kind} tab={tab} /> }))}
        />
      )}
      {empty && <ChartEmpty>No applicants for {year} yet.</ChartEmpty>}
      <ActionLine>
        {active === "seats" ? <SeatKey /> : <span />}
        {years.length > 0 && <YearPick years={years} year={year} current={current} />}
      </ActionLine>
    </Card>
  )
}

/**
 * The kit's choice list, its name "Admission year" kept for screen readers:
 * every year with an applicant, newest first. The current admission year is
 * the page without `?year`, so Home's plain link always opens on it.
 */
function YearPick({ years, year, current }: { years: number[]; year: number; current: number }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const labelId = useId()

  function show(value: string) {
    const next = new URLSearchParams(params)
    if (Number(value) === current) next.delete("year")
    else next.set("year", value)
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  return (
    <div>
      <span id={labelId} className="sr-only">
        Admission year
      </span>
      <Select
        aria-labelledby={labelId}
        fit
        options={years.map((option) => ({ value: String(option), label: String(option) }))}
        value={String(year)}
        onValueChange={show}
      />
    </div>
  )
}

function ChartPanel({ tab }: { tab: ChartTab }) {
  return (
    <Chart>
      {(mark) => (
        <>
          {tab.kind === "classes" && <ColumnChart points={tab.points} mark={mark} />}
          {tab.kind === "months" && <LineChart points={tab.points} drawn={tab.drawn} mark={mark} />}
          {tab.kind === "status" && <BarList rows={tab.points.map((point) => ({ label: point.label, value: point.value, quiet: point.label === "Declined" }))} />}
          {tab.kind === "seats" && <SeatCapsulesPanel tab={tab} mark={mark} />}
          {tab.kind === "sources" && <RingChart points={tab.points} total={tab.total} totalWords={tab.total === 1 ? "application" : "applications"} mark={mark} />}
        </>
      )}
    </Chart>
  )
}
