import { managesStaff, type StaffMember } from "@/lib/services/staff-auth"

import type { AuditRecordLink } from "../_audit-words"
import { currentNavHref, navFor, STAFF_NAV } from "../navigation"

/**
 * Where an entry's sheet leads for this person. The Super Admin goes to an
 * application's History; anyone else to the application, as History is not
 * theirs. A page that isn't in their sidebar gets no link.
 */
export function entryLink(link: AuditRecordLink | null, staff: Pick<StaffMember, "permissions" | "superAdmin" | "managedRoleIds">): AuditRecordLink | null {
  if (!link || staff.permissions.includes("audit.view")) return link
  const href = link.href.replace(/^(\/staff\/applicants\/[^/?]+)\/history$/, "$1")
  const pages = navFor(staff.permissions, STAFF_NAV, { managesStaff: managesStaff(staff) }).map((entry) => entry.href)
  return currentNavHref(href.split("?")[0], pages) ? { ...link, href } : null
}
