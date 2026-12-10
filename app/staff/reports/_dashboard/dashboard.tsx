import type { SupabaseClient } from "@supabase/supabase-js"

import { CountFigure, SectionTitle, StatusLine, TileGrid } from "@/components/kit"
import { formatCount } from "@/lib/format"
import { currentAdmissionYear, tanzaniaToday } from "@/lib/school-calendar"
import { getLeadsByClass, getMetricCounts, getSeatFiguresByClass, listEnrollmentYears, type DashboardMetric } from "@/lib/services/dashboard"

import "../reports.css"

import { parsePanelFilters, parseSeatsYear } from "./filters"
import { LeadsByClassTable } from "./leads-by-class"
import { DashboardPanel } from "./panel"
import { SeatsByClassPanel } from "./seats-by-class"

type SearchParams = { [key: string]: string | string[] | undefined }

// The single-number panels, in the order they appear. Each has its own key in
// the page address. Later dashboard tickets add a line here.
export const METRIC_TILES: { metric: DashboardMetric; key: string; title: string; counts: string }[] = [
  { metric: "visited_leads", key: "visited", title: "Visited applicants", counts: "Counted by Visit date" },
  { metric: "interviewed_leads", key: "interviewed", title: "Interviewed applicants", counts: "Children, counted by interview date" },
  { metric: "passed_interviews", key: "passed", title: "Passed interviews", counts: "Counted by interview date" },
  { metric: "conditional_interviews", key: "conditional", title: "Conditional interviews", counts: "Counted by interview date" },
  { metric: "failed_interviews", key: "failed", title: "Failed interviews", counts: "Counted by interview date" },
  { metric: "enrolled_students", key: "enrolled", title: "Enrolled students", counts: "Counted by the date Enrolled was triggered" },
]

// The Leads by enrollment class panel's key in the page address.
const CLASSES_KEY = "classes"

// The dashboard on the Reports page, for staff who may view leads. Rendered on
// every request, so the counts are always current. Seats by class shows only
// for staff who may view payments; `canOpenSeats` adds its link to the Seats
// screen.
export async function Dashboard({
  supabase,
  searchParams,
  canOpenSeats,
}: {
  supabase: SupabaseClient
  searchParams: SearchParams
  canOpenSeats: boolean
}) {
  const today = tanzaniaToday()
  const defaultYear = currentAdmissionYear(today)
  const query = toURLSearchParams(searchParams)
  const classFilters = parsePanelFilters(searchParams, CLASSES_KEY, defaultYear)
  const asked = METRIC_TILES.map((tile) => ({ ...tile, filters: parsePanelFilters(searchParams, tile.key, defaultYear) }))
  // Every tile's count in one call, each with its own filters and its own answer.
  const [years, counts, byClass, seats] = await Promise.all([
    listEnrollmentYears(supabase),
    getMetricCounts(supabase, asked),
    getLeadsByClass(supabase, classFilters),
    getSeatFiguresByClass(supabase, parseSeatsYear(searchParams), today),
  ])
  const tiles = asked.map((tile, i) => ({ ...tile, count: counts[i] }))
  const enrollmentYears = years.ok ? years.data : []

  return (
    <section aria-labelledby="dashboard-heading" className="rp-dash">
      <SectionTitle as="h2" id="dashboard-heading" flush>
        Dashboard
      </SectionTitle>
      <TileGrid>
        {tiles.map((tile) => (
          <DashboardPanel
            key={tile.key}
            panelKey={tile.key}
            title={tile.title}
            filters={tile.filters}
            defaultYear={defaultYear}
            enrollmentYears={enrollmentYears}
            searchParams={query}
            className="kit-cgrid-tile"
          >
            {tile.count.ok ? (
              <CountFigure value={formatCount(tile.count.data)} caption={tile.counts} data-testid={`${tile.key}-count`} />
            ) : (
              <StatusLine role={false}>This count could not be loaded. Try again in a moment.</StatusLine>
            )}
          </DashboardPanel>
        ))}
        {/* On wide screens the table stands in the right-hand column, beside the tiles. */}
        <DashboardPanel
          panelKey={CLASSES_KEY}
          title="Applicants by enrollment class"
          filters={classFilters}
          defaultYear={defaultYear}
          enrollmentYears={enrollmentYears}
          searchParams={query}
          className="kit-cgrid-side"
        >
          {byClass.ok ? (
            <LeadsByClassTable counts={byClass.data} />
          ) : (
            <StatusLine role={false}>These counts could not be loaded. Try again in a moment.</StatusLine>
          )}
        </DashboardPanel>
        {/* Left out for staff who may not view payments. */}
        {(seats.ok || seats.error !== "forbidden") && (
          <SeatsByClassPanel
            seats={seats}
            canOpenSeats={canOpenSeats}
            className="kit-cgrid-wide"
          />
        )}
      </TileGrid>
    </section>
  )
}

function toURLSearchParams(params: SearchParams): URLSearchParams {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    const values = Array.isArray(value) ? value : value === undefined ? [] : [value]
    for (const each of values) query.append(key, each)
  }
  return query
}
