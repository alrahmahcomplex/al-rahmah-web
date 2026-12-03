import type { SupabaseClient } from "@supabase/supabase-js"
import type { ReactNode } from "react"

import { Note } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import { getLeadAccess } from "@/lib/services/lead-access"

import StaffNotFound from "../not-found"
import { accessNeeds } from "./needs"
import { NoAccessPage } from "./no-access-page"

type Viewer = { permissions: readonly Permission[] }

function Unavailable() {
  return (
    <Note tone="bad" role="alert">
      This application could not be loaded. Try again in a moment.
    </Note>
  )
}

// One student's page for someone who can't see the student: its title, then
// No access. The request is sent from Applicants.
export function StudentNoAccessPage({ title, needs }: { title: string; needs: Permission[] }) {
  return <NoAccessPage title={title} thing="this student" page="applicants" needs={needs} unavailable={<Unavailable />} />
}

// A student's page whose read found nothing: No access when the student is in
// a school the viewer can't see, asking for that school; otherwise not found.
export async function MissingStudent({
  supabase,
  viewer,
  leadId,
  title,
}: {
  supabase: SupabaseClient
  viewer: Viewer
  leadId: string
  title: string
}): Promise<ReactNode> {
  const access = await getLeadAccess(supabase, leadId)
  if ("school" in access) return <StudentNoAccessPage title={title} needs={accessNeeds(viewer, { schools: [access.school] })} />
  if (!access.ok && access.error === "unavailable") return <Unavailable />
  return <StaffNotFound />
}
