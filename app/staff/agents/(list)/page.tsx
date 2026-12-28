import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { LIST_ROWS_COOKIE, listViewCookie } from "@/components/kit/shell/cookies"
import { tanzaniaToday } from "@/lib/school-calendar"
import { getAgentAccess } from "@/lib/services/agent-access"
import { getEmailClaimQueue } from "@/lib/services/agent-email-claims"
import { BATCH_LIMIT, getInviteBudgetUsed, readInviteBudgetConfig } from "@/lib/services/agent-invite-batches"
import { getStandardDiscountSummary } from "@/lib/services/discount-codes"
import { listAllAgents } from "@/lib/services/marketing-agents"
import { parseTableState } from "@/lib/table-page"
import { createClient } from "@/utils/supabase/server"

import { mayDelete } from "../../_delete-records/words"
import { seenRows } from "../../_table/seen-rows"
import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { AgentsBoard } from "../agents-board"
import { readAgentRows } from "../agent-rows"
import { AGENTS_TABLE, movedAddress } from "../board"
import { readImportName } from "../import-name"
import { budgetLeftLine, budgetLine } from "../invite-batch-outcome"
import "../agents.css"

// Send invites runs as a Server Action of this page, one invite at a time,
// and stops itself at BATCH_TIME_LIMIT_MS (45 s). Sixty seconds is within
// Vercel Hobby's function limit with or without Fluid compute.
export const maxDuration = 60

export const metadata: Metadata = {
  title: pageTitle("Marketing Agents"),
}

/**
 * Every Marketing Agent, retired ones too, searched, filtered, sorted and
 * paged in the browser on the standard table (#818). The server reads each
 * agent's account, the notes their sheet shows and their waiting email claims;
 * the address is the list's own, apart from `import`, whose name is read here.
 */
export default async function MarketingAgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("leads.view")) return <StaffForbidden title="Marketing Agents" thing="Marketing Agents" />
  const canApprove = staff.permissions.includes("agents.approve")

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) for (const each of [value ?? []].flat()) params.append(key, each)
  const moved = movedAddress(params)
  if (moved) redirect(moved)

  const supabase = await createClient()
  const budgetConfig = readInviteBudgetConfig()
  const [list, access, standard, queue, filterNames, budgetUsed] = await Promise.all([
    listAllAgents(supabase),
    getAgentAccess(supabase),
    getStandardDiscountSummary(supabase),
    getEmailClaimQueue(supabase),
    readImportName(supabase, parseTableState(AGENTS_TABLE, params).own),
    canApprove && budgetConfig ? getInviteBudgetUsed(supabase) : null,
  ])
  if (!list.ok) return <Unavailable />

  const { rows, emailUnknown, claimsUnknown } = await readAgentRows(supabase, list.data, queue)

  const accessOff = access.ok && !access.data.enabled
  const jar = await cookies()

  return (
    <AgentsBoard
      rows={seenRows(AGENTS_TABLE, staff, rows)}
      total={rows.filter((row) => !row.retired).length}
      today={tanzaniaToday()}
      savedRows={parseRows(jar.get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      savedView={jar.get(listViewCookie(AGENTS_TABLE.key))?.value}
      permissions={staff.permissions}
      canDelete={mayDelete(staff.permissions, "marketing_agent")}
      standard={standard.ok ? { amount: standard.data.amount, agentsOnStandard: standard.data.approvedAgentsOnStandard } : null}
      accessOff={accessOff}
      emailUnknown={emailUnknown}
      claimsUnknown={claimsUnknown}
      filterNames={filterNames}
      invites={{
        batchLimit: BATCH_LIMIT,
        budget: budgetConfig ? budgetLeftLine(budgetConfig, budgetUsed?.ok ? budgetUsed.data : null) : null,
        blocked: !budgetConfig ? budgetLine(null, null) : accessOff ? "Agent access is off, so no invites can be sent." : null,
      }}
    />
  )
}

function Unavailable() {
  return (
    <>
      <PageHeader title="Marketing Agents" />
      <Note tone="bad" role="alert">
        Marketing Agents could not be loaded. Try again in a moment.
      </Note>
    </>
  )
}
