import type { Metadata, Viewport } from "next"
import { cookies } from "next/headers"

import type { ShellItem } from "@/components/kit/shell/types"
import { parseSidebarCookies, SIDEBAR_RAIL_COOKIE, SIDEBAR_WIDTH_COOKIE } from "@/components/kit/shell/cookies"
import { MotionProvider } from "@/components/kit/motion-provider"
import { PORTAL_APP_METADATA, PORTAL_THEME_COLOR } from "@/lib/portal-app"
import { managesStaff } from "@/lib/services/staff-auth"
import { IS_DEMO_SITE } from "@/lib/site-hosts"

import { BELL_SCREENS } from "./bell-screens"
import { bellPending, requestCounts } from "./nav-counts"
import { navFor, STAFF_HOME } from "./navigation"
import { requireStaff } from "./session"
import type { ShellBell } from "./shell-types"
import { SEARCH_PAGE_HREFS } from "./_new-shell/search-areas"
import { StaffShell } from "./_new-shell/staff-shell"

// Kept out of search results. The not-found and forbidden notices are drawn by
// the pages themselves, so Next.js no longer marks them (#437, #441). Part of
// the portal, which installs as an app (#497).
export const metadata: Metadata = { ...PORTAL_APP_METADATA, robots: { index: false } }

export const viewport: Viewport = { themeColor: PORTAL_THEME_COLOR }

// Signs the staff member in, reads what the shell needs (the entries they
// may see, the bell's count, the sidebar cookies) and hands it to the shell.
// The cookies are read here and nowhere above (ADR 0006).
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff()
  const entries = [STAFF_HOME, ...navFor(staff.permissions, undefined, { managesStaff: managesStaff(staff) })]
  const items: ShellItem[] = entries.map(({ href, label, group, iconName }) => ({ href, label, group, iconName }))

  // The bell is for whoever may open a request screen, and counts what waits there.
  const bellScreens = entries.filter((entry) => BELL_SCREENS.includes(entry.href)).map((entry) => entry.href)
  const [counts, cookieStore] = await Promise.all([bellScreens.length ? requestCounts(staff) : {}, cookies()])
  const sidebar = parseSidebarCookies(cookieStore.get(SIDEBAR_RAIL_COOKIE)?.value, cookieStore.get(SIDEBAR_WIDTH_COOKIE)?.value)
  const bell: ShellBell = bellScreens.length ? { pending: bellPending(bellScreens, counts) } : null

  return (
    <MotionProvider>
      <StaffShell
        items={items}
        person={{
          name: staff.name,
          roleName: staff.roleName,
          canResetDemo: IS_DEMO_SITE && staff.permissions.includes("lifecycle.intervene"),
        }}
        bell={bell}
        folded={sidebar.folded}
        sidebarWidth={sidebar.width}
        canSearch={entries.some((entry) => SEARCH_PAGE_HREFS.includes(entry.href))}
      >
        {children}
      </StaffShell>
    </MotionProvider>
  )
}
