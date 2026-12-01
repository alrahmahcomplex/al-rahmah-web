import { tanzaniaToday } from "@/lib/school-calendar"
import { getLeadClosure } from "@/lib/services/lead-closure"
import { listRefunds } from "@/lib/services/school-fee-refunds"
import { createClient } from "@/utils/supabase/server"

import { readFee, readLostSeat } from "./lead-reads"
import type { LeadPanelProps } from "./panels"
import { RecordRefund } from "./refund-sheet"
import { refundClosedText, refundStepText } from "./refund-outcome"

// The School fee tab's refund card (#590, prototype Seat Map Build 2 v3,
// "Lost seat and refund"), for staff who may view payments. On an open
// application whose child is on Lost seats with money paid: "Refund the
// parent", with Record a refund for staff who may record payments. Once the
// refund has closed the application: what closed it.
export async function RefundSection({ lead, staff, open }: LeadPanelProps) {
  if (!staff.permissions.includes("payments.view")) return null
  return open ? <RefundStep lead={lead} canRecord={staff.permissions.includes("payments.record")} /> : <RefundClosed lead={lead} />
}

async function RefundStep({ lead, canRecord }: { lead: LeadPanelProps["lead"]; canRecord: boolean }) {
  const [lost, fee] = await Promise.all([readLostSeat(lead.id), readFee(lead.id)])
  if (!lost.ok || !lost.data) return null
  // Nothing to give back: a lost child who paid nothing, or a fee that can't be read.
  const totalPaid = fee.ok && fee.data.kind === "fee" ? fee.data.totalPaid : 0
  if (totalPaid <= 0) return null

  return (
    <section aria-labelledby="lead-refund" className="lr-step">
      <div>
        <h2 id="lead-refund" className="kit-card-title">
          Refund the parent
        </h2>
        <p className="kit-card-cap">{refundStepText(lost.data)}</p>
      </div>
      {canRecord && (
        <RecordRefund
          child={{
            leadId: lead.id,
            studentName: lead.studentName.toUpperCase(),
            admissionNumber: lead.admissionNumber,
            totalPaid,
          }}
          today={tanzaniaToday()}
        />
      )}
    </section>
  )
}

async function RefundClosed({ lead }: { lead: LeadPanelProps["lead"] }) {
  if (lead.status !== "Declined") return null
  const supabase = await createClient()
  const [closure, refunds] = await Promise.all([getLeadClosure(supabase, lead.id), listRefunds(supabase, lead.id)])
  if (!closure.ok || !refunds.ok) return null
  const decline = closure.data.decline
  if (!decline?.declinedAt || decline.reason !== "No seat available") return null
  // The refund that closed it: recorded in the same moment as the decline,
  // so a later decline for another reason, after a reopening, shows nothing.
  const declinedAt = Date.parse(decline.declinedAt)
  const refund = refunds.data.find((each) => Date.parse(each.recordedAt) === declinedAt)
  if (!refund) return null

  return (
    <section aria-labelledby="lead-refund-closed" className="lr-closed">
      <h2 id="lead-refund-closed" className="kit-card-title">
        The application is closed
      </h2>
      <p className="lr-quiet">{refundClosedText(refund)}</p>
    </section>
  )
}
