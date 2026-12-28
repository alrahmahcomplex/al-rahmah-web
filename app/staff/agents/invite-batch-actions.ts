"use server"

import { revalidatePath } from "next/cache"

import { getInviteBatchReport, readInviteBudgetConfig, sendInviteBatch } from "@/lib/services/agent-invite-batches"
import { requirePermission } from "@/lib/services/staff-auth"
import { agentInviteSender } from "@/utils/supabase/admin"
import { createClient } from "@/utils/supabase/server"

import { agentSetPasswordUrl } from "./invite-link"
import { batchToast, type BatchActionOutcome } from "./invite-batch-outcome"

// Send invites in the Agents More menu (#192, #669, #818): one batch, within one
// import when the list shows one. The answer is the batch's counts, read
// from its report, for the toast.
export async function sendMarketingAgentInviteBatch(importBatchId: string | null): Promise<BatchActionOutcome> {
  if (importBatchId !== null && typeof importBatchId !== "string") return { status: "refused", message: "That import can't be found." }
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "agents.approve")
  if (!allowed.ok) {
    if (allowed.error === "signed-out") return { status: "refused", message: "Your session has ended. Sign in again, then try again." }
    if (allowed.error === "unavailable") return { status: "refused", message: "No invites were sent. Try again in a moment." }
    return { status: "refused", message: "You don't have permission to send invites." }
  }
  const config = readInviteBudgetConfig()
  if (!config) {
    return {
      status: "refused",
      message: "No invites were sent: the daily email budget isn't configured (EMAIL_DAILY_CAP and STAFF_INVITE_RESERVE).",
    }
  }

  const result = await sendInviteBatch(supabase, agentInviteSender(), await agentSetPasswordUrl(), { config, importBatchId })
  revalidatePath("/staff/agents", "layout")
  const counts = async (batchId: string) => {
    const report = await getInviteBatchReport(supabase, { batchId })
    return report.ok && report.data ? report.data.counts : null
  }
  if (result.ok) return { status: "finished", message: batchToast(await counts(result.data.batchId)) }
  switch (result.error.kind) {
    case "forbidden":
      return { status: "refused", message: "You don't have permission to send invites." }
    case "access-off":
      return { status: "refused", message: "No invites were sent: agent access is off. Turn it on first." }
    default:
      if (result.error.batchId) {
        const got = await counts(result.error.batchId)
        return { status: "stopped", message: `The batch stopped early because something went wrong. ${batchToast(got)}` }
      }
      return { status: "refused", message: "No invites were sent. Try again in a moment." }
  }
}
