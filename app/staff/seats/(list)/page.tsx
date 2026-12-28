import type { Metadata } from "next"
import { Suspense } from "react"

import { Note, PageHeader, PageStack, pageTitle, ScrollToAnchor, Tabs } from "@/components/kit"
import { tanzaniaToday } from "@/lib/school-calendar"
import { listFeeSchedules } from "@/lib/services/fees"
import { getSeatFiguresByClass } from "@/lib/services/dashboard"
import { getYearStreamChildren, getYearStreams } from "@/lib/services/streams"
import { createClient } from "@/utils/supabase/server"

import { namedSeatsTab } from "../../_home/seats-named"
import { seatsAnchor } from "../../_new-shell/search-anchors"
import { parseScheduleYear } from "../../fees/years"
import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { defaultSeatsYear } from "../format"
import { StreamsView } from "../streams-view"

export const metadata: Metadata = {
  title: pageTitle("Seats"),
}

const yearHref = (year: number) => `/staff/seats?year=${year}`

// The streams of a year (#449): their seats, the children placed in them
// and the children waiting for one, for staff who can view payments; only
// staff who manage academic years change them. Drawn in the new shell (#329).
export default async function SeatsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("payments.view")) return <StaffForbidden title="Seats" thing="seats" />
  const supabase = await createClient()
  const schedules = await listFeeSchedules(supabase)
  const years = schedules.ok ? schedules.data.map((schedule) => schedule.year).toSorted((a, b) => a - b) : []
  const { year: requested } = await searchParams
  const year = requested === undefined ? defaultSeatsYear(years, tanzaniaToday()) : parseScheduleYear(requested)
  const manages = staff.permissions.includes("academic_years.manage")
  const [streams, previous, children, figures] =
    year === null
      ? [null, null, null, null]
      : await Promise.all([
          getYearStreams(supabase, year),
          years.includes(year - 1) ? getYearStreams(supabase, year - 1) : null,
          // The Change sheet shows who would move where, so only the Manager reads the children placed.
          manages ? getYearStreamChildren(supabase, year) : null,
          // The chart's paid, part-paid and Occupied seats; a year with no Fee schedule has none to read.
          years.includes(year) ? getSeatFiguresByClass(supabase, year) : null,
        ])
  const tabs =
    years.length > 0 ? (
      <Tabs
        label="Enrollment years"
        tabs={years.map((each) => ({ label: String(each), href: yearHref(each) }))}
        current={year === null ? null : yearHref(year)}
      />
    ) : null

  if (!schedules.ok || (streams !== null && !streams.ok)) {
    return (
      <>
        <PageHeader title="Seats" />
        <PageStack>
          {tabs}
          <Note tone="bad" role="alert">
            The seats could not be loaded. Try again in a moment.
          </Note>
        </PageStack>
      </>
    )
  }
  if (year === null || streams === null) {
    return (
      <>
        <PageHeader title="Seats" />
        <PageStack>
          {tabs}
          <p className="kit-text">
            {requested === undefined ? "No fee schedule has been set up yet, so there are no seats to count." : "Choose a year from 2000 to 2999."}
          </p>
        </PageStack>
      </>
    )
  }
  return (
    <>
      {/* A class opened from the top bar search. */}
      <Suspense>
        <ScrollToAnchor />
      </Suspense>
      <StreamsView
      data={streams.data}
      previous={previous?.ok ? previous.data : null}
      who={{
        manages,
        mayDecline: manages && staff.permissions.includes("leads.decline"),
        imports: staff.permissions.includes("current_students.manage") && staff.permissions.includes("leads.view"),
      }}
      tabs={tabs}
      // Without the figures the chart hides; the class cards still show.
      chart={figures?.ok ? namedSeatsTab(figures.data.classes, year, (className) => `#${seatsAnchor(className)}`) : null}
      // Without the children the Change sheet can’t say who moves, so the pencils hide; the page still shows.
      placed={children?.ok ? children.data : null}
      />
    </>
  )
}
