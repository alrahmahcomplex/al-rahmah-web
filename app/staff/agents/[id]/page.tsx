import type { Metadata } from "next"
import { cookies, headers } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE } from "@/components/kit/shell/cookies"
import { referralLink, requestOrigin } from "@/lib/agent-registration"
import { currentAdmissionYear, tanzaniaToday } from "@/lib/school-calendar"
import { getEmailClaimQueue } from "@/lib/services/agent-email-claims"
import { getAgentRecordStudents } from "@/lib/services/agent-record-students"
import { getStandardDiscountSummary } from "@/lib/services/discount-codes"
import { getAgent } from "@/lib/services/marketing-agents"
import { createClient } from "@/utils/supabase/server"

import { mayDelete } from "../../_delete-records/words"
import StaffForbidden from "../../forbidden"
import StaffNotFound from "../../not-found"
import { requireStaff } from "../../session"
import { readAgentRows } from "../agent-rows"
import { AgentRecord } from "./agent-record"
import type { StudentRow } from "./students-board"
import { parseStudentsYear } from "./students-board"
import "../../interviews/interviews.css"
import "../agents.css"

export const metadata: Metadata = {
  title: pageTitle("Marketing Agent"),
}

/**
 * One Marketing Agent's record (#670, spec #666 decisions 16–22, prototype
 * B1nQxzuAU68nMuy94osFze v8): the title with the year's count, the key
 * facts, and the agent's students for one admission year. The server reads
 * the agent as the list does and the year's students; the table's search,
 * filters and pages are the page's own, in the address.
 */
export default async function AgentRecordPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("leads.view")) return <StaffForbidden title="Marketing Agent" thing="this Marketing Agent" />
  const canApprove = staff.permissions.includes("agents.approve")

  const [{ id }, asked] = await Promise.all([params, searchParams])
  const first = (key: string) => {
    const value = asked[key]
    return Array.isArray(value) ? value[0] : value
  }
  const year = parseStudentsYear({ get: (key) => first(key) ?? null, getAll: () => [] }) ?? currentAdmissionYear()

  const supabase = await createClient()
  const [agent, queue, standard] = await Promise.all([getAgent(supabase, id), getEmailClaimQueue(supabase), getStandardDiscountSummary(supabase)])
  if (!agent.ok) return <Unavailable />
  if (!agent.data) return <StaffNotFound />

  const [read, students] = await Promise.all([readAgentRows(supabase, [agent.data], queue), getAgentRecordStudents(supabase, agent.data.id, year)])
  if (!students.ok) {
    if (students.error === "forbidden") return <StaffForbidden title="Marketing Agent" thing="this Marketing Agent" />
    if (students.error === "not-found") return <StaffNotFound />
    return <Unavailable />
  }
  const row = read.rows[0]

  const rows: StudentRow[] = students.data.students.map((student) => ({
    id: student.id,
    admissionNumber: student.admissionNumber,
    studentName: student.studentName.toUpperCase(),
    className: student.className,
    status: student.status,
    closed: student.closed,
    createdAt: student.createdAt,
    appliedOn: tanzaniaToday(new Date(student.createdAt)),
    custodian: student.custodian && {
      name: student.custodian.name.toUpperCase(),
      phone: student.custodian.phone,
      relationship: student.custodian.relationship === "Other" ? student.custodian.description || "Other" : student.custodian.relationship,
    },
    feePaid: student.feePaid,
    amountOff: student.amountOff,
  }))

  // The year box's years (decision 20): those with students, and the current admission year, newest first.
  const counts = new Map(students.data.years.map((each) => [each.year, each.count]))
  const offered = [...new Set([...counts.keys(), currentAdmissionYear(), students.data.year])].sort((a, b) => b - a)
  const origin = requestOrigin(await headers())

  return (
    <AgentRecord
      agent={row}
      year={students.data.year}
      years={offered.map((each) => ({ year: each, count: counts.get(each) ?? 0 }))}
      rows={rows}
      anyStudents={students.data.years.length > 0}
      hidden={students.data.years.length > 0 ? students.data.hidden : students.data.hiddenTotal}
      today={tanzaniaToday()}
      savedRows={parseRows((await cookies()).get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      referralLink={origin && !row.retired ? referralLink(origin, row.code) : null}
      canApprove={canApprove}
      canDelete={mayDelete(staff.permissions, "marketing_agent")}
      canManageDiscounts={staff.permissions.includes("discount_codes.manage")}
      standard={standard.ok ? standard.data.amount : null}
      emailUnknown={read.emailUnknown}
      claimsUnknown={read.claimsUnknown}
    />
  )
}

function Unavailable() {
  return (
    <>
      <PageHeader title="Marketing Agent" back={{ fallback: "/staff/agents", within: "/staff" }} />
      <Note tone="bad" role="alert">
        This agent could not be loaded. Try again in a moment.
      </Note>
    </>
  )
}
