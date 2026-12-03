import type { Permission } from "@/lib/permissions"
import type { School } from "@/lib/services/no-access"

// Who opens a page of students, and what a page that shows No access asks
// for (school split, #614 decision 7, prototype v6). A school is seen
// through its permission; the Super Admin holds every permission.

type Viewer = { permissions: readonly Permission[] }

export const SCHOOLS: readonly School[] = ["primary", "secondary"]

const SCHOOL_PERMISSION: Record<School, Permission> = { primary: "school.primary", secondary: "school.secondary" }

export function seesSchool(viewer: Viewer, school: School): boolean {
  return viewer.permissions.includes(SCHOOL_PERMISSION[school])
}

/** The schools the viewer sees. */
export function schoolsSeen(viewer: Viewer): School[] {
  return SCHOOLS.filter((school) => seesSchool(viewer, school))
}

// A role with neither school sees no student anywhere.
export function seesNoSchool(viewer: Viewer): boolean {
  return !SCHOOLS.some((school) => seesSchool(viewer, school))
}

// A page of students opens for someone who holds its permission and sees a
// school; anyone else gets its No access state.
export function opensStudentPage(viewer: Viewer, permission: Permission = "leads.view"): boolean {
  return viewer.permissions.includes(permission) && !seesNoSchool(viewer)
}

// What a page's request asks for: its permission when the role lacks it, and
// the schools it doesn't see among `schools` (by default both, when it sees
// neither). The database keeps only what the role lacks.
export function accessNeeds(
  viewer: Viewer,
  { permission = "leads.view", schools }: { permission?: Permission; schools?: readonly School[] } = {},
): Permission[] {
  const asked = schools ?? (seesNoSchool(viewer) ? SCHOOLS : [])
  return [
    ...(viewer.permissions.includes(permission) ? [] : [permission]),
    ...asked.filter((school) => !seesSchool(viewer, school)).map((school) => SCHOOL_PERMISSION[school]),
  ]
}
