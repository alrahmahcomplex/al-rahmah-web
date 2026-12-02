import "server-only"

import { getBellCounts } from "@/lib/services/bell-counts"
import { managesStaff, type StaffMember } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

// What waits on the request screens the bell covers (app/staff/bell-screens.ts),
// by href, in one call: Pending discount requests, Sibling ones included
// (#310), for staff who may approve discounts, and Pending reopening requests
// for staff who may approve reopenings and view leads, and the access
// requests waiting for whoever manages staff (#619). A count that can't be
// read is left out rather than holding up every staff page.
export async function requestCounts(
  staff: Pick<StaffMember, "permissions" | "superAdmin" | "managedRoleIds">,
): Promise<Partial<Record<string, number>>> {
  const counts: Partial<Record<string, number>> = {}
  const decidesDiscounts = staff.permissions.includes("discounts.approve")
  const decidesReopenings = staff.permissions.includes("reopenings.approve") && staff.permissions.includes("leads.view")
  const answersAccess = managesStaff(staff)
  if (!decidesDiscounts && !decidesReopenings && !answersAccess) return counts
  const read = await getBellCounts(await createClient())
  if (!read.ok) return counts
  if (read.data.discountRequests !== null) counts["/staff/discounts"] = read.data.discountRequests
  if (read.data.reopeningRequests !== null) counts["/staff/reopenings"] = read.data.reopeningRequests
  if (answersAccess) counts["/staff/roles"] = read.data.accessRequests
  return counts
}

// The bell's number (#322): the Pending requests on the request screens this
// staff member may open (app/staff/bell-screens.ts), from requestCounts.
export function bellPending(screens: readonly string[], counts: Partial<Record<string, number>>): number {
  return screens.reduce((pending, href) => pending + (counts[href] ?? 0), 0)
}
