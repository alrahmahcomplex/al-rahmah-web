"use server"

import { tanzaniaToday } from "@/lib/school-calendar"
import { managesStaff } from "@/lib/services/staff-auth"
import { SEARCH_QUERY_MAX, searchStaffApp } from "@/lib/services/staff-search"
import { createClient } from "@/utils/supabase/server"

import { requireStaff } from "../session"
import { searchAreasFor } from "./search-areas"
import { searchViewGroups, type SearchViewGroup } from "./search-view"

/**
 * The top bar search, as the box asks for it after a short pause: the
 * matches in each area the signed-in person may open, checked here against
 * their permissions as the sidebar checks them, and again by row-level
 * security on every read. The Pages group is the box's own.
 */
export async function searchStaffAppAction(query: string): Promise<{ ok: true; groups: SearchViewGroup[] } | { ok: false }> {
  const staff = await requireStaff()
  const typed = typeof query === "string" ? query.trim().slice(0, SEARCH_QUERY_MAX) : ""
  const areas = searchAreasFor(staff.permissions, managesStaff(staff))
  if (typed === "" || areas.length === 0) return { ok: true, groups: [] }
  const found = await searchStaffApp(await createClient(), typed, {
    areas,
    today: tanzaniaToday(),
    managedRoles: staff.superAdmin ? "all" : staff.managedRoleIds,
  })
  if (!found.ok) return { ok: false }
  return { ok: true, groups: searchViewGroups(typed, found.data) }
}
