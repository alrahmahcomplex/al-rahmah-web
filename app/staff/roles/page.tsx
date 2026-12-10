import type { Metadata } from "next"
import { Suspense } from "react"

import { Columns, Note, PageHeader, pageTitle, ScrollToAnchor } from "@/components/kit"
import { EVERY_ROLE_PERMISSIONS, SCHOOL_PERMISSIONS } from "@/lib/permissions"
import { getWaitingAccessRequests } from "@/lib/services/access-requests"
import { getStaffAdminHistory, getStaffAndRoles } from "@/lib/services/staff-admin"
import { managesStaff } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import StaffForbidden from "../forbidden"
import { requireStaff } from "../session"
import { givablePermissions } from "./access-requests"
import { History } from "./history"
import { RolePane } from "./role-pane"
import { RoleRail } from "./role-rail"
import { managesRole, roleView, type Viewer } from "./view"
import "./roles.css"

export const metadata: Metadata = {
  title: pageTitle("Staff and roles"),
}

export default async function StaffAndRolesPage({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const staff = await requireStaff()
  // The Super Admin, and holders of a role that manages other roles' staff (#241).
  if (!managesStaff(staff)) return <StaffForbidden title="Staff and roles" thing="staff and roles" />
  const viewer: Viewer = { id: staff.id, superAdmin: staff.superAdmin, managedRoleIds: staff.managedRoleIds }

  const supabase = await createClient()
  const [overview, waiting] = await Promise.all([getStaffAndRoles(supabase), getWaitingAccessRequests(supabase)])
  const heading = <PageHeader title="Staff and roles" />
  if (!overview.ok) {
    return (
      <>
        {heading}
        <Note tone="bad" role="alert">
          Staff and roles could not be loaded. Try again in a moment.
        </Note>
      </>
    )
  }

  const { role: requested } = await searchParams
  const yourRoleId = overview.data.staff.find((s) => s.id === staff.id)?.roleId
  // The Super Admin sees every role; someone who manages staff, only the
  // roles they manage (#619).
  const listed = overview.data.roles.filter((r) => managesRole(viewer, r.id))
  // Someone who manages staff opens on the first current role they manage;
  // the Super Admin, whose own role is never listed, on the first role.
  const firstManaged = listed.find((r) => !r.retired)?.id
  const selectedId =
    [requested, firstManaged, listed[0]?.id].find((id) => id && listed.some((r) => r.id === id)) ?? ""
  const role = roleView(overview.data, selectedId, viewer)
  // Every role holds View applicants, so it has no box. The school boxes come
  // first: the pane lists them first, and so does what a save changed.
  const isSchool = (name: string) => SCHOOL_PERMISSIONS.some((school) => school.name === name)
  const listedPermissions = overview.data.permissions.filter((p) => !EVERY_ROLE_PERMISSIONS.includes(p.name))
  const shown = [...listedPermissions.filter((p) => isSchool(p.name)), ...listedPermissions.filter((p) => !isSchool(p.name))]
  // Someone who manages the role sees only the boxes they can give (#619).
  const givable = givablePermissions(
    shown.map((p) => p.name),
    staff,
    overview.data.roles.find((r) => r.id === selectedId)?.permissions ?? [],
  )
  // The access requests waiting at the top of this role. A list that can't
  // be read leaves the cards out; the bell says so when it opens.
  const requests = waiting.ok ? waiting.data.filter((request) => request.roleId === selectedId) : []
  // The history is the Super Admin's alone (#237).
  const history = staff.permissions.includes("audit.view") ? await getStaffAdminHistory(supabase, overview.data) : null

  return (
    <>
      {heading}
      {/* A person opened from the top bar search. */}
      <Suspense>
        <ScrollToAnchor block="center" />
      </Suspense>
      <Columns rail data-stage-fill="">
        <RoleRail roles={listed} selectedId={selectedId} yourRoleId={yourRoleId ?? null} viewer={viewer} />
        {role && (
          <RolePane
            key={role.id}
            role={role}
            permissions={role.canEditRoles ? shown : shown.filter((p) => givable.includes(p.name))}
            requests={requests}
          >
            {history && <History result={history} />}
          </RolePane>
        )}
      </Columns>
    </>
  )
}
