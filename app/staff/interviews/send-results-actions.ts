"use server"

import { OFFICE_PHONE } from "@/lib/office"
import type { InterviewResult as InterviewOutcome } from "@/lib/services/interviews"
import { getResultSmsBudget, sendResultSms, type ResultSmsBudget } from "@/lib/services/result-sms"
import { smsSender } from "@/lib/services/sms"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"
import { smsClient } from "@/utils/supabase/sms"

// Sending many results by SMS from the Interviews list (prototype
// KA76QVeYBjdbNQn6RD63t9, screen 5, approved 2026-12-02). The page sends the
// ticked results one at a time, so it can say how far it has got, and stops
// once today's SMS are used up. Each is its own release, as if sent from its
// record. The database checks results.send and the whole gate again, and
// takes only a result that is ready to send: never sent, or changed since.

// What one send is told: sent; didn't go, worth trying again (Beem didn't
// take it, or the app couldn't reach the database); today's SMS are used up;
// can't go by SMS (no Tanzanian mobile on the record, or names too long), to
// send from the record instead; or refused because the result moved on (sent
// meanwhile, corrected, the fee no longer Paid, …).
export type ListSendOutcome =
  | { status: "sent" }
  | { status: "not_sent" }
  | { status: "limit" }
  | { status: "refused"; reason: "cannot" | "moved" }

// shown is the result and score the list showed for it; a result corrected
// since goes nowhere (refused), so a family never gets one staff didn't see.
export async function sendResultFromList(
  leadId: string,
  interviewId: string,
  shown: { result: InterviewOutcome; score: number },
): Promise<ListSendOutcome> {
  if (typeof leadId !== "string" || typeof interviewId !== "string") return { status: "refused", reason: "moved" }
  if (!shown || typeof shown.result !== "string" || typeof shown.score !== "number") return { status: "refused", reason: "moved" }
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "results.send")
  if (!allowed.ok) return { status: "refused", reason: "moved" }
  const secret = smsClient()
  if (!secret) return { status: "not_sent" }

  const sent = await sendResultSms(supabase, secret, smsSender(), {
    leadId,
    interviewId,
    seenReleases: null,
    shown: { result: shown.result, score: shown.score },
    officePhone: OFFICE_PHONE,
  })
  if (sent.ok) return { status: "sent" }
  if (sent.error.code === "budget_reached") return { status: "limit" }
  if (sent.error.code === "not_sent" || sent.error.code === "unavailable") return { status: "not_sent" }
  if (sent.error.code === "no_sms_number" || sent.error.code === "too_long") return { status: "refused", reason: "cannot" }
  return { status: "refused", reason: "moved" }
}

// Today's SMS budget and what is left of it, for the confirmation. Null when
// it can't be read; the sends still stop at the budget.
export async function readResultSmsBudget(): Promise<ResultSmsBudget | null> {
  const supabase = await createClient()
  const read = await getResultSmsBudget(supabase)
  return read.ok ? read.data : null
}
