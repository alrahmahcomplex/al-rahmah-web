import type { Permission } from "@/lib/permissions"
import type { SearchArea } from "@/lib/services/staff-search"

import { canSeeFeeAmounts } from "../fees/years"
import { navFor, STAFF_NAV } from "../navigation"
import { SEARCH_AREA_PAGES } from "./search-view"

// Which areas the top bar search reads for a person: the pages of the 8 the
// sidebar gives them (navFor). The Fee schedule's rows show its amounts,
// which only staff who can view payments read, so it needs that too.

/** The pages the top bar search reaches. The box shows for anyone who may open one of them. */
export const SEARCH_PAGE_HREFS: readonly string[] = Object.values(SEARCH_AREA_PAGES).map((page) => page.href)

export function searchAreasFor(permissions: readonly Permission[], managesStaff: boolean): SearchArea[] {
  const open = new Set(navFor(permissions, STAFF_NAV, { managesStaff }).map((entry) => entry.href))
  return (Object.keys(SEARCH_AREA_PAGES) as SearchArea[]).filter(
    (area) => open.has(SEARCH_AREA_PAGES[area].href) && (area !== "fees" || canSeeFeeAmounts(permissions)),
  )
}
