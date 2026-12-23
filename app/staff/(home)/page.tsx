import type { Metadata } from "next"
import { Suspense } from "react"

import { Columns, Eyebrow, FoldingButton, Note, PageStack, pageTitle, StatColumn } from "@/components/kit"
import { currentAdmissionYear, tanzaniaToday } from "@/lib/school-calendar"
import { countPendingDiscountRequests } from "@/lib/services/discounts"
import { getOverdueCount } from "@/lib/services/follow-ups"
import { getAdmissionYears, getHomeChartCounts } from "@/lib/services/home-charts"
import { countInterviewsByDay, countRegistrationsByDay } from "@/lib/services/home-stats"
import { getMyNotices } from "@/lib/services/staff-admin"
import { createClient } from "@/utils/supabase/server"

import { mayReadActivity } from "../_home/activity-data"
import { ActivityLog, ActivitySkeleton } from "../_home/activity-log"
import { ChartCard } from "../_home/chart-card"
import { classesTab, monthsTab, sourcesTab, statusTab, type ChartTab } from "../_home/charts"
import { FindFamily } from "../_home/find-family"
import { Notices } from "../_home/notices"
import { mayCallBack, mayDecideDiscounts, mayOpenSeats, quickActions } from "../_home/quick-action-list"
import { QuickActions } from "../_home/quick-actions"
import { namedSeatsTab, needCaption } from "../_home/seats-named"
import { seatsOnOpening, seatsToDraw } from "../_home/seats-on-opening"
import { StatCard } from "../_home/stat-card"
import { appliedCard, appliedRange, homeDate, interviewCard, interviewRange, pickedDay, pickedWeek } from "../_home/stats"
import { mayRegister } from "../check-in/new/permissions"
import { accessNeeds, opensStudentPage } from "../no-access/needs"
import { NoAccessCard } from "../no-access/no-access-page"
import { requireStaff } from "../session"
import "../_home/home.css"

export const metadata: Metadata = {
  title: pageTitle("Home"),
}

const REGISTER_HREF = "/staff/check-in/new"
const DAY_WORDS = { pick: "Open the calendar", choose: "Choose a date", close: "Close", reset: "Back to today" }
const WEEK_WORDS = { pick: "Show another week", choose: "Choose a week", close: "Close", reset: "Back to this week" }

type SearchParams = Promise<Record<string, string | string[] | undefined>>
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined)

// Home (#323), laid out as prototype v40's bento: the date, the check-in bar
// beside Register students, then the chart card (#405) ending level with the
// two stat cards beside it, and the quick actions as a row of tiles under
// both. The Activity log (#406) takes the full width below, loading on its
// own so the rest of Home never waits for it.
// Every count is read only for someone who may see it today: the
// applications for leads.view, the seats for payments.view, as the
// dashboard shows them. Someone who sees no students (no leads.view, or no
// school) gets the No access card in the chart's place and nothing else
// (#614 decision 7, prototype v6).
export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff()
  const supabase = await createClient()
  const permissions = staff.permissions
  const today = tanzaniaToday()
  if (!opensStudentPage(staff)) {
    const notices = await getMyNotices(supabase)
    return (
      <PageStack className="hm" data-rise="group">
        <HomeNotices notices={notices} />
        <h1 className="sr-only">Home</h1>
        <Eyebrow>{homeDate(today)}</Eyebrow>
        <Columns fixedSide stretch collapse="page" className="hm-body">
          <div className="hm-main">
            <NoAccessCard
              flat
              className="hm-chart kit-ch-box"
              aria-label="Charts"
              thing="applicants’ numbers"
              page="home"
              needs={accessNeeds(staff)}
              unavailable={<Note tone="bad">The numbers could not be counted. Try again in a moment.</Note>}
            />
          </div>
        </Columns>
      </PageStack>
    )
  }
  const params = await searchParams
  const admissionYear = currentAdmissionYear(today)
  // The year asked for in `?year=` from the card's year list (#518), else the current one.
  const asked = Number(one(params.year))
  const askedYear = Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : admissionYear
  const day = pickedDay(one(params.day), today)
  const week = pickedWeek(one(params.week), today)

  const canView = permissions.includes("leads.view")
  const canSeeSeats = permissions.includes("payments.view")
  const canRegister = mayRegister(permissions)
  const interviews = interviewRange(day ?? today)
  const applied = appliedRange(week, today)

  const [notices, interviewCounts, appliedCounts, overdue, seats, discounts, askedCounts, chartYears] = await Promise.all([
    getMyNotices(supabase),
    canView ? countInterviewsByDay(supabase, interviews.from, interviews.to) : null,
    canView ? countRegistrationsByDay(supabase, applied.from, applied.to) : null,
    mayCallBack(permissions) ? getOverdueCount(supabase) : null,
    canSeeSeats ? seatsOnOpening(supabase, today) : null,
    mayDecideDiscounts(permissions) ? countPendingDiscountRequests(supabase) : null,
    // Every applicant enrolling in the year picked, imported records with the rest (#518).
    canView ? getHomeChartCounts(supabase, askedYear) : null,
    canView ? getAdmissionYears(supabase) : null,
  ])
  // The years with an applicant, and the current one even before its first.
  const years = chartYears?.ok ? [...new Set([admissionYear, ...chartYears.data])].toSorted((a, b) => b - a) : []
  // A year the list does not offer (an old link, or a year whose last applicant has gone) shows the current one.
  const chartYear = years.includes(askedYear) ? askedYear : admissionYear
  const [chartCounts, chartSeats] = await Promise.all([
    chartYear === askedYear ? askedCounts : canView ? getHomeChartCounts(supabase, chartYear) : null,
    seats?.ok ? seatsToDraw(supabase, seats.data, chartYear, today) : seats,
  ])

  const actions = quickActions({
    permissions,
    overdue: overdue?.ok ? overdue.data : null,
    seatsCaption: mayOpenSeats(permissions) && seats?.ok && seats.data.streams ? needCaption(seats.data.streams) : null,
    waitingDiscounts: discounts?.ok ? discounts.data : null,
  })
  const statsFailed =
    (interviewCounts && !interviewCounts.ok) ||
    (appliedCounts && !appliedCounts.ok) ||
    (chartCounts && !chartCounts.ok) ||
    (chartYears && !chartYears.ok) ||
    (chartSeats && !chartSeats.ok)
  const counts = chartCounts?.ok ? chartCounts.data : null
  // A year still taking applicants: Months runs on to this month.
  const open = chartYear >= admissionYear
  // v40 order, Sources first and so the one shown; a tab with nothing to draw is left out.
  const charts = [
    counts && sourcesTab(counts),
    counts && classesTab(counts),
    counts && monthsTab(counts, today, open),
    counts && statusTab(counts),
    chartSeats?.ok && chartSeats.data ? namedSeatsTab(chartSeats.data, chartYear) : null,
  ].filter((tab): tab is ChartTab => !!tab)

  return (
    <PageStack className="hm" data-rise="group">
      <HomeNotices notices={notices} />
      <h1 className="sr-only">Home</h1>
      <Eyebrow>{homeDate(today)}</Eyebrow>
      {(canView || canRegister) && (
        <Columns fixedSide collapse="page" className="hm-top">
          {canView && <FindFamily />}
          {canRegister && <FoldingButton href={REGISTER_HREF} label="Register students" size="wide" className="hm-reg" />}
        </Columns>
      )}
      <Columns fixedSide stretch collapse="page" className="hm-body">
        <div className="hm-main">
          {(charts.length > 0 || years.length > 0) && <ChartCard tabs={charts} years={years} year={chartYear} current={admissionYear} empty={counts?.total === 0} />}
        </div>
        <StatColumn>
          {interviewCounts?.ok && (
            <StatCard card={interviewCard(day, today, interviewCounts.data)} param="day" today={today} picked={day} words={DAY_WORDS} />
          )}
          {appliedCounts?.ok && (
            <StatCard card={appliedCard(week, today, appliedCounts.data)} param="week" today={today} picked={week} words={WEEK_WORDS} />
          )}
        </StatColumn>
      </Columns>
      {statsFailed && <Note tone="bad">The numbers could not be counted. Try again in a moment.</Note>}
      <QuickActions actions={actions} />
      {mayReadActivity(permissions) && (
        <Suspense fallback={<ActivitySkeleton />}>
          <ActivityLog permissions={permissions} today={today} />
        </Suspense>
      )}
    </PageStack>
  )
}

function HomeNotices({ notices }: { notices: Awaited<ReturnType<typeof getMyNotices>> }) {
  return notices.ok ? (
    <Notices notices={notices.data} />
  ) : (
    <Note tone="bad">Recent changes to your account could not be loaded. Try again in a moment.</Note>
  )
}
