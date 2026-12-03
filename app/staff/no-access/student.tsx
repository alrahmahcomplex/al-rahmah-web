import type { ReactNode } from "react"

import { Note } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import type { AccessRequestPage } from "@/lib/services/access-requests"
import type { NoAccess } from "@/lib/services/no-access"
import type { Result } from "@/lib/services/result"

import StaffNotFound from "../not-found"
import { accessNeeds } from "./needs"
import { NoAccessPage } from "./no-access-page"

type Viewer = { permissions: readonly Permission[] }

const UNAVAILABLE = (
  <Note tone="bad" role="alert">
    This application could not be loaded. Try again in a moment.
  </Note>
)

// One student's page for someone who can't see the student: its title, then
// No access. `page` is where the request says it came from.
export function StudentNoAccessPage({
  title,
  needs,
  page = "applicants",
  unavailable = UNAVAILABLE,
}: {
  title: string
  needs: Permission[]
  page?: AccessRequestPage
  unavailable?: ReactNode
}) {
  return <NoAccessPage title={title} thing="this student" page={page} needs={needs} unavailable={unavailable} />
}

// A student's page whose read found nothing, given the answer of the access
// check for it (lead_access, re_application_access): No access when the
// student is in a school the viewer can't see, asking for that school;
// otherwise not found. `unavailable` is the note under the title when the
// request can't be read; `failed`, the whole page when the check fails.
export async function MissingStudent({
  viewer,
  title,
  access,
  page,
  unavailable = UNAVAILABLE,
  failed = unavailable,
}: {
  viewer: Viewer
  title: string
  access: Promise<Result<null, "not-found" | "unavailable"> | NoAccess>
  page?: AccessRequestPage
  unavailable?: ReactNode
  failed?: ReactNode
}): Promise<ReactNode> {
  const answer = await access
  if ("school" in answer) {
    return <StudentNoAccessPage title={title} page={page} unavailable={unavailable} needs={accessNeeds(viewer, { schools: [answer.school] })} />
  }
  if (!answer.ok && answer.error === "unavailable") return failed
  return <StaffNotFound />
}
