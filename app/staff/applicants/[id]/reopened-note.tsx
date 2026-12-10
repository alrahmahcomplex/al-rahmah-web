import { CardStack } from "@/components/kit"
import { getLeadClosure } from "@/lib/services/lead-closure"
import { createClient } from "@/utils/supabase/server"

import type { LeadPanelProps } from "./panels"
import { retakeChoiceText } from "./reopening-decision-outcome"
import { dayOf } from "./reopening-outcome"

// The Reopened after decline note (#101), on a lead an approval brought back
// from Declined: when, by whom, and the retake choice when it applied. A lead
// never reopened from Declined shows nothing. Read-only, so it stays on a lead
// declined again.
export async function ReopenedNote({ lead }: LeadPanelProps) {
  if (!lead.initiallyDeclined) return null
  const closure = await getLeadClosure(await createClient(), lead.id)
  if (!closure.ok || !closure.data.reopenedAfterDecline) return null

  const { reopenedAt, approvedBy, enrolWithoutRetake } = closure.data.reopenedAfterDecline
  const retake = retakeChoiceText(enrolWithoutRetake)
  return (
    <CardStack as="section" aria-label="Reopened after decline">
      <h2 className="kit-card-title">Reopened after decline</h2>
      <p className="kit-text">
        Approved by {approvedBy} on {dayOf(reopenedAt)}.{retake && ` ${retake}.`}
      </p>
    </CardStack>
  )
}
