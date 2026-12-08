import type { Metadata } from "next"
import { cookies } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { tanzaniaToday } from "@/lib/school-calendar"
import { getAgentAccess } from "@/lib/services/agent-access"
import { getEmailClaimQueue } from "@/lib/services/agent-email-claims"
import { getAgentImport } from "@/lib/services/agent-import"
import { BATCH_LIMIT, getInviteBudgetUsed, readInviteBudgetConfig } from "@/lib/services/agent-invite-batches"
import { getStandardDiscountSummary } from "@/lib/services/discount-codes"
import { listAllAgents } from "@/lib/services/marketing-agents"
import { createClient } from "@/utils/supabase/server"

import { mayDelete } from "../../_delete-records/words"
import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { LIST_ROWS_COOKIE } from "../../shell-cookies"
import { AgentsBoard } from "../agents-board"
import { readAgentRows } from "../agent-rows"
import { parseBoard } from "../board"
import { budgetLeftLine, budgetLine } from "../invite-batch-outcome"
import "../../interviews/interviews.css"
import "../agents.css"

// Send invites runs as a Server Action of this page, one invite at a time,
// and stops itself at BATCH_TIME_LIMIT_MS (45 s). Sixty seconds is within
// Vercel Hobby's function limit with or without Fluid compute.
export const maxDuration = 60

export const metadata: Metadata = {
  title: pageTitle("Marketing Agents"),
}

const WHEN = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Dar_es_Salaam",
})

/**
 * Every Marketing Agent, retired ones too, searched, filtered, sorted and
 * paged in the browser as Applicants is (#669, spec #666, prototype
 * B1nQxzuAU68nMuy94osFze v8). The server reads each agent's account, the
 * notes their sheet shows and their waiting email claims; the address is the
 * list's own, apart from `import`, whose label is read here.
 */
export default async function MarketingAgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("leads.view")) return <StaffForbidden />
  const canApprove = staff.permissions.includes("agents.approve")
  const canManageDiscounts = staff.permissions.includes("discount_codes.manage")

  const asked = await searchParams
  const first = (key: string) => {
    const value = asked[key]
    return Array.isArray(value) ? value[0] : value
  }
  const importBatch = parseBoard({ get: (key) => first(key) ?? null, getAll: () => [] }).importBatch

  const supabase = await createClient()
  const budgetConfig = readInviteBudgetConfig()
  const [list, access, standard, queue, batch, budgetUsed] = await Promise.all([
    listAllAgents(supabase),
    getAgentAccess(supabase),
    getStandardDiscountSummary(supabase),
    getEmailClaimQueue(supabase),
    importBatch ? getAgentImport(supabase, importBatch) : null,
    canApprove && budgetConfig ? getInviteBudgetUsed(supabase) : null,
  ])
  if (!list.ok) return <Unavailable />

  const { rows, emailUnknown, claimsUnknown } = await readAgentRows(supabase, list.data, queue)

  const accessOff = access.ok && !access.data.enabled
  const importLabel = !importBatch
    ? null
    : batch?.ok && batch.data
      ? `Agents created by the import of ${batch.data.fileName} on ${WHEN.format(new Date(batch.data.importedAt))}${batch.data.importedBy ? ` by ${batch.data.importedBy}` : ""}`
      : "Agents created by an import that can't be found"

  return (
    <AgentsBoard
      rows={rows}
      today={tanzaniaToday()}
      savedRows={parseRows((await cookies()).get(LIST_ROWS_COOKIE)?.value) ?? DEFAULT_ROWS}
      canApprove={canApprove}
      canDelete={mayDelete(staff.permissions, "marketing_agent")}
      canManageDiscounts={canManageDiscounts}
      standard={standard.ok ? { amount: standard.data.amount, agentsOnStandard: standard.data.approvedAgentsOnStandard } : null}
      accessOff={accessOff}
      emailUnknown={emailUnknown}
      claimsUnknown={claimsUnknown}
      importLabel={importLabel}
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
