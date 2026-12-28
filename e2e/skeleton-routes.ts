// Every staff loading.tsx, and how the skeleton outline spec opens its page
// (#510). tests/unit/skeleton-routes.test.ts fails when a loading.tsx under
// app/staff has no row here, so a new page cannot ship without the check.
//
// A row that draws an outline is opened from `from` by a client navigation,
// as staff open it, and its skeleton is compared with the page it stands
// for. A row that draws no outline names why; the unit test checks that its
// loading.tsx really draws none. Each row runs as the seeded Super Admin
// against seeded data (supabase/seeds/), so each page shows one state; where
// other specs can change that state, the row names a fixture that pins it.
//
// A nested row's path is the exact URL its `from` page links to, query and
// all: the router shares a loading outline across queries, so a link to the
// same page with another query would stand in for the row's own prefetch.

/** Seeded rows whose ids are made when the seeds run. */
export type SeededIds = { stream: string; reApplication: string }

type Href = string | ((ids: SeededIds) => string)

export type OutlineRoute = {
  /** The loading.tsx, from the repository root. */
  loading: string
  /** The page the row opens. */
  path: Href
  /**
   * The page the navigation starts from: the page above it, as staff open
   * it. Left out, Discounts (Group links for Discounts itself).
   */
  from?: Href
  /**
   * Top-level parts of the page, by layout class, that show only in some
   * states and that the skeleton leaves out, each with the reason. Any
   * other part the skeleton leaves out fails the check.
   */
  optional?: Record<string, string>
  /**
   * Data the spec makes sure of before it opens the page, for a part that
   * shows only once other specs have made that data (see FIXTURES in
   * e2e/skeleton-outline.spec.ts).
   */
  fixture?: "earlier-agent-import"
}

export type NoOutlineRoute = {
  loading: string
  /** Why this loading.tsx draws no outline. */
  none: string
}

export type SkeletonRoute = OutlineRoute | NoOutlineRoute

export const BARAKA = "1ead0000-0000-4000-8000-000000000002"
/** Closed, so it can be reopened (supabase/seeds/80_closure.sql). */
export const CLOSED_LEAD = "1ead0000-0000-4000-8000-000000000005"
/** A second seeded applicant (supabase/seeds/95_dashboard.sql): the Family page opens on any two students. */
const FAMILY_SECOND = "1ead2031-0000-4000-8000-000000000017"

export const SKELETON_ROUTES: SkeletonRoute[] = [
  {
    loading: "app/staff/(home)/loading.tsx",
    path: "/staff",
    optional: { "hm-notices": "Changes to your account shows only after someone else changes the signed-in account." },
  },
  { loading: "app/staff/applicants/(list)/loading.tsx", path: "/staff/applicants" },
  { loading: "app/staff/applicants/[id]/(record)/loading.tsx", path: `/staff/applicants/${BARAKA}`, from: "/staff/applicants" },
  {
    loading: "app/staff/applicants/[id]/history/loading.tsx",
    path: `/staff/applicants/${BARAKA}/history`,
    from: `/staff/applicants/${BARAKA}`,
  },
  {
    loading: "app/staff/applicants/[id]/reopen/loading.tsx",
    path: `/staff/applicants/${CLOSED_LEAD}/reopen?source=lead`,
    from: `/staff/applicants/${CLOSED_LEAD}`,
  },
  { loading: "app/staff/interviews/loading.tsx", path: "/staff/interviews" },
  { loading: "app/staff/enrollments/loading.tsx", path: "/staff/enrollments" },
  { loading: "app/staff/follow-ups/loading.tsx", path: "/staff/follow-ups" },
  { loading: "app/staff/reopenings/loading.tsx", path: "/staff/reopenings" },
  { loading: "app/staff/discounts/loading.tsx", path: "/staff/discounts", from: "/staff/group-links" },
  { loading: "app/staff/re-applications/(list)/loading.tsx", path: "/staff/re-applications" },
  {
    loading: "app/staff/re-applications/[id]/loading.tsx",
    path: (ids) => `/staff/re-applications/${ids.reApplication}`,
    from: "/staff/re-applications",
  },
  { loading: "app/staff/seats/(list)/loading.tsx", path: "/staff/seats" },
  { loading: "app/staff/seats/[year]/[class]/(class)/loading.tsx", path: "/staff/seats/2031/std-2", from: "/staff/seats" },
  {
    loading: "app/staff/seats/[year]/[class]/[stream]/loading.tsx",
    path: (ids) => `/staff/seats/2031/std-2/${ids.stream}`,
    from: "/staff/seats/2031/std-2",
  },
  { loading: "app/staff/seats/import/loading.tsx", path: "/staff/seats/import", from: "/staff/seats" },
  { loading: "app/staff/fees/(list)/loading.tsx", path: "/staff/fees" },
  { loading: "app/staff/fees/[year]/loading.tsx", path: "/staff/fees/2027", from: "/staff/fees" },
  { loading: "app/staff/agents/(list)/loading.tsx", path: "/staff/agents" },
  // The seeded agent BJN-402 and its student for 2027 (supabase/seeds/40_agents.sql), the year pinned.
  { loading: "app/staff/agents/[id]/loading.tsx", path: "/staff/agents/a4a4a4a4-0000-4000-8000-000000000002?year=2027", from: "/staff/agents" },
  // Earlier imports shows once an import has run; the fixture makes sure one has.
  { loading: "app/staff/agents/import/loading.tsx", path: "/staff/agents/import", from: "/staff/agents", fixture: "earlier-agent-import" },
  { loading: "app/staff/promo-codes/loading.tsx", path: "/staff/promo-codes" },
  {
    loading: "app/staff/group-links/loading.tsx",
    path: "/staff/group-links",
    optional: { "kit-tabs": "The saved years show once a group link is saved; other specs save them." },
  },
  { loading: "app/staff/reports/loading.tsx", path: "/staff/reports" },
  { loading: "app/staff/audit/loading.tsx", path: "/staff/audit" },
  { loading: "app/staff/roles/loading.tsx", path: "/staff/roles" },
  { loading: "app/staff/family/loading.tsx", path: `/staff/family?students=${BARAKA},${FAMILY_SECOND}` },
  { loading: "app/staff/check-in/new/loading.tsx", path: "/staff/check-in/new" },
  {
    loading: "app/staff/check-in/(redirect)/loading.tsx",
    none: "Check-in redirects to Home, so nothing shows before the redirect.",
  },
  {
    loading: "app/staff/check-in/[id]/loading.tsx",
    none: "A family's check-in is a task: it shows the Finding the family… illustration, not a page outline (design/states/loading.md).",
  },
  {
    loading: "app/staff/[...rest]/loading.tsx",
    none: "An unknown staff path shows nothing before its not-found page.",
  },
]

export const DEFAULT_FROM = "/staff/discounts"
