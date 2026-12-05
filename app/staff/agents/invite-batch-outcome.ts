import type { InviteBudgetConfig, StopReason } from "@/lib/services/agent-invite-batches"


// The Agents screen's words for invite batches (#192). Times are in East
// Africa Time. "Sent" means Auth accepted the email, never that it arrived.

// Short reason why a batch stopped; also used by the Audit page (#504).
export const BATCH_STOP_SHORT_LABELS: Readonly<Record<StopReason, string>> = {
  done: "Every agent waiting for an invite was tried",
  batch_limit: "Stopped after the most one batch sends",
  daily_budget: "Stopped at today's budget for agent invites",
  hourly_limit: "Stopped at Supabase's hourly email limit",
  time_limit: "Stopped at the time one batch may take",
  access_off: "Stopped because agent access was turned off",
}

// The provider's day is the UTC day, which starts at 03:00 East Africa Time.
const BUDGET_RESETS = "03:00 East Africa Time"

function agentBudget(config: InviteBudgetConfig): string {
  return `${Math.max(config.dailyCap - config.staffReserve, 0)} a day (the email service's ${config.dailyCap}, less ${config.staffReserve} kept for staff invites)`
}

// The Send invites dialog's line on today's budget, or why there is none.
export function budgetLine(config: InviteBudgetConfig | null, usedToday: number | null): string {
  if (!config) return "The daily email budget isn't configured (EMAIL_DAILY_CAP and STAFF_INVITE_RESERVE), so no batch can be sent."
  const budget = Math.max(config.dailyCap - config.staffReserve, 0)
  if (usedToday === null) return `Today's budget for agent invites is ${agentBudget(config)}. It resets at ${BUDGET_RESETS}.`
  return `Today's budget for agent invites: ${Math.min(usedToday, budget)} of ${budget} used, ${Math.max(budget - usedToday, 0)} left. That's ${agentBudget(config)}; it resets at ${BUDGET_RESETS}.`
}

// The Send invites sheet's quiet line (#669): "Today: 41 of 100 emails left."
export function budgetLeftLine(config: InviteBudgetConfig, usedToday: number | null): string | null {
  if (usedToday === null) return null
  const budget = Math.max(config.dailyCap - config.staffReserve, 0)
  return `Today: ${Math.max(budget - usedToday, 0)} of ${budget} emails left.`
}

export type BatchActionOutcome =
  | { status: "finished"; message: string }
  | { status: "stopped"; message: string }
  | { status: "refused"; message: string }

// Send invites' only result (#669, spec #666 decision 14): "Invites: 8 sent, 1 failed."
export function batchToast(counts: { sent: number; failed: number } | null): string {
  if (!counts) return "Invites sent. Reload the page to see each agent's account."
  return `Invites: ${counts.sent} sent${counts.failed > 0 ? `, ${counts.failed} failed` : ""}.`
}
