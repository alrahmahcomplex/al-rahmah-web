import type { ReactNode } from "react"

import { ButtonRow, Card, CardHead, CardStack, TextLinkTo } from "@/components/kit"
import type { DashboardFilters } from "@/lib/services/dashboard"

import { defaultPanelFilters, isFiltered, panelHref, periodLabel } from "./filters"
import { PanelFilter } from "./panel-filter"

// The head of a dashboard card: its title (which names the card), the line
// under it, and the filter on the right.
export function PanelHead({
  headingId,
  title,
  period,
  periodTestId,
  filter,
}: {
  headingId: string
  title: string
  period: ReactNode
  periodTestId: string
  filter?: ReactNode
}) {
  return (
    // An h3: under the Dashboard heading, as before the redesign.
    <CardHead level={3} titleId={headingId} title={title} caption={<span data-testid={periodTestId}>{period}</span>} actions={filter} />
  )
}

// One dashboard panel: its title, the period and intake it shows, its filter,
// and a one-click way back to All time and the current admission year. Every
// dashboard panel, tile or table, is one of these.
export function DashboardPanel({
  panelKey,
  title,
  filters,
  defaultYear,
  enrollmentYears,
  searchParams,
  className,
  children,
}: {
  panelKey: string
  title: string
  filters: DashboardFilters
  defaultYear: number
  enrollmentYears: number[]
  // The whole page's query, so clearing this panel leaves the others alone.
  searchParams: URLSearchParams
  // Where the panel sits in the dashboard's grid.
  className?: string
  children: ReactNode
}) {
  const headingId = `${panelKey}-heading`
  return (
    <Card aria-labelledby={headingId} className={className}>
      <CardStack>
        <PanelHead
          headingId={headingId}
          title={title}
          periodTestId={`${panelKey}-period`}
          period={
            <>
              {periodLabel(filters.period)}
              {" · "}
              {filters.enrollmentYear === null ? "All years" : `Enrollment year ${filters.enrollmentYear}`}
            </>
          }
          filter={<PanelFilter panelKey={panelKey} title={title} filters={filters} defaultYear={defaultYear} enrollmentYears={enrollmentYears} />}
        />
        {children}
        {isFiltered(filters, defaultYear) && (
          <ButtonRow links>
            <TextLinkTo href={panelHref(searchParams, panelKey, defaultPanelFilters(defaultYear), defaultYear)} scroll={false}>
              Show all time for {defaultYear}
            </TextLinkTo>
          </ButtonRow>
        )}
      </CardStack>
    </Card>
  )
}
