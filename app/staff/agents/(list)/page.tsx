import type { Metadata } from "next"
import { cookies } from "next/headers"

import { Note, PageHeader, pageTitle } from "@/components/kit"
import { DEFAULT_ROWS, parseRows } from "@/components/kit/rows"
import { tanzaniaToday } from "@/lib/school-calendar"
import { getAgentAccess } from "@/lib/services/agent-access"
import { getEmailClaimQueue, getSignUpNotes, type QueueClaim, type SignUpNote } from "@/lib/services/agent-email-claims"
import { getAgentImport } from "@/lib/services/agent-import"
import { BATCH_LIMIT, getInviteBudgetUsed, readInviteBudgetConfig } from "@/lib/services/agent-invite-batches"
import { getAgentInvites } from "@/lib/services/agent-invites"
import { getSignInRemovals } from "@/lib/services/agent-sign-in-removal"
import { getStandardDiscountSummary } from "@/lib/services/discount-codes"
import { listAllAgents } from "@/lib/services/marketing-agents"
import type { Result } from "@/lib/services/result"
import { createClient } from "@/utils/supabase/server"

import { mayDelete } from "../../_delete-records/words"
import StaffForbidden from "../../forbidden"
import { requireStaff } from "../../session"
import { LIST_ROWS_COOKIE } from "../../shell-cookies"
import { AgentsBoard } from "../agents-board"
import { accountKind, parseBoard, type AgentRow, type StatusTag } from "../board"
import { budgetLeftLine, budgetLine } from "../invite-batch-outcome"
import { removedLine, statusChangeLine } from "../outcome"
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

  const ids = list.data.map((agent) => agent.id)
  const [invites, signUpNotes, removals] = await Promise.all([
    inChunks(ids, (chunk) => getAgentInvites(supabase, chunk)),
    inChunks(ids, (chunk) => getSignUpNotes(supabase, chunk)),
    inChunks(ids, (chunk) => getSignInRemovals(supabase, chunk)),
  ])
  const claims = new Map<string, QueueClaim[]>()
  if (queue.ok) for (const entry of queue.data) claims.set(entry.agentId, entry.claims)

  const rows: AgentRow[] = list.data.map((agent) => {
    const note = invites.ok ? invites.data.get(agent.id) : undefined
    const retired = agent.retiredAt !== null
    const switchedOff = agent.switchedOffAt !== null
    const tag: StatusTag = retired ? "Retired" : switchedOff ? "Switched off" : agent.status
    const failed = note?.lastAttempt && note.lastAttempt.result !== "sent" ? note.lastAttempt.at : null
    const removed = removals.ok ? removals.data.get(agent.id) : undefined
    const typed = signUpNotes.ok ? typedCodeLine(signUpNotes.data.get(agent.id)) : null
    return {
      id: agent.id,
      fullName: agent.fullName.toUpperCase(),
      storedName: agent.fullName,
      code: agent.code,
      phone: agent.phone,
      whatsapp: agent.whatsapp,
      email: note?.email ?? null,
      status: agent.status,
      tag,
      retired,
      switchedOff,
      account: accountKind({ status: agent.status, retired }, note),
      sentAt: note?.sentAt ?? null,
      failedAt: failed,
      joined: note?.joined ?? false,
      everSent: Boolean(note?.sentAt),
      batchable: tag === "Approved" && Boolean(note?.email) && (note?.state === "invite_not_sent" || note?.state === "invite_expired"),
      registeredAt: agent.registeredAt,
      registeredOn: tanzaniaToday(new Date(agent.registeredAt)),
      imported: agent.importBatchId !== null,
      importBatchId: agent.importBatchId,
      approvedBy: agent.approvedBy,
      approvedAt: agent.approvedAt,
      ownDiscount: agent.interviewDiscount,
      discount: agent.discountAmount,
      leadCount: agent.leadCount,
      notes: [typed, statusChangeLine(agent), removed ? removedLine(removed) : null].filter((line): line is string => line !== null),
      claims: claims.get(agent.id) ?? [],
    }
  })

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
      emailUnknown={!invites.ok}
      claimsUnknown={!queue.ok}
      importLabel={importLabel}
      invites={{
        batchLimit: BATCH_LIMIT,
        budget: budgetConfig ? budgetLeftLine(budgetConfig, budgetUsed?.ok ? budgetUsed.data : null) : null,
        blocked: !budgetConfig ? budgetLine(null, null) : accessOff ? "Agent access is off, so no invites can be sent." : null,
      }}
    />
  )
}

// The per-agent reads answer at most 1000 rows a call (PostgREST's limit),
// so a long list is read in parts and put back together.
const CHUNK = 500
async function inChunks<T, E>(ids: string[], read: (chunk: string[]) => Promise<Result<Map<string, T>, E>>): Promise<Result<Map<string, T>, E>> {
  const parts = []
  for (let from = 0; from < ids.length; from += CHUNK) parts.push(read(ids.slice(from, from + CHUNK)))
  const merged = new Map<string, T>()
  for (const part of await Promise.all(parts)) {
    if (!part.ok) return part
    for (const [id, value] of part.data) merged.set(id, value)
  }
  return { ok: true, data: merged }
}

// A code typed at sign-up that the record didn't get (#193), and why: never
// adopted, because someone holds or held it, or applicants carry it.
function typedCodeLine(note: SignUpNote | undefined): string | null {
  if (!note) return null
  const reasons = [
    note.holder ? `it belongs to ${note.holder.fullName} (${note.holder.code})` : null,
    note.retiredHolder ? "a retired record held it" : null,
    note.leadCount > 0 ? `${note.leadCount} ${note.leadCount === 1 ? "applicant carries" : "applicants carry"} it` : null,
  ].filter(Boolean)
  return `Typed ${note.typedCode} at sign-up, not used${reasons.length > 0 ? `: ${reasons.join("; ")}` : ""}.`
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
