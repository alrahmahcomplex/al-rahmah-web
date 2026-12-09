import { CardPart, EmptyState, FieldHint, Note, Tag } from "@/components/kit"
import { tzs } from "@/lib/format"
import { getLeadInterviews, type LeadInterview } from "@/lib/services/interviews"
import { getLeadReferral, type LeadReferral, type ReferralState } from "@/lib/services/referral"
import { createClient } from "@/utils/supabase/server"

import { ReferralEditor } from "./referral-editor"
import { deletedHolderLabel, PROMO_NO_AGENT, promoStateLabel, referralFeeLine } from "./referral-outcome"

const STATE_LABEL: Record<ReferralState, string> = {
  approved: "Approved",
  pending: "Pending",
  switched_off: "Switched off",
  unrecognised: "Unrecognised",
}

// The lead's Referral code panel: the code, its state and the agent or
// Promo code it names, and the expected interview fee, or the amount paid
// once the current interview's fee is Paid. Staff who hold leads.edit get
// Edit and Clear on an open lead; everyone else, and a closed lead, read it
// only.
export async function ReferralSection({ leadId, canEdit }: { leadId: string; canEdit: boolean }) {
  const supabase = await createClient()
  const [referral, interviews] = await Promise.all([getLeadReferral(supabase, leadId), getLeadInterviews(supabase, leadId)])
  // The newest registration is the current interview.
  const current = interviews.ok ? (interviews.data[0] ?? null) : null

  return (
    <section aria-labelledby="lead-referral" className="kit-card-stack">
      <h2 id="lead-referral" className="kit-card-title">
        Referral code
      </h2>
      {!referral.ok ? (
        <Note tone="bad" role="alert">The referral code could not be loaded. Try again in a moment.</Note>
      ) : (
        <div className="flex flex-col gap-4">
          <Code referral={referral.data} />
          <Fee referral={referral.data} current={current} />
          {canEdit && (
            <ReferralEditor
              key={leadId}
              leadId={leadId}
              current={
                referral.data.code
                  ? { code: referral.data.code, holderName: referral.data.kind === "none" ? null : referral.data.holderName }
                  : null
              }
              discountApplied={referral.data.discountApplied}
            />
          )}
        </div>
      )}
    </section>
  )
}

function Code({ referral }: { referral: LeadReferral }) {
  if (!referral.code || !referral.state) return <EmptyState size="line" title="No referral code." />
  const promo = referral.kind === "promo"
  const deleted = referral.discountState === "deleted"
  const label = deleted
    ? deletedHolderLabel(referral.kind)
    : promo
      ? promoStateLabel(referral.discountState ?? "unrecognised")
      : STATE_LABEL[referral.state]
  const good = !deleted && (promo ? referral.discountState === "active" : referral.state === "approved")
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="kit-num kit-strong text-lg" aria-label="Code">
          {referral.code}
        </p>
        <Tag tone={good ? "ok" : referral.state === "unrecognised" && !promo ? "bad" : "line"}>{label}</Tag>
      </div>
      {promo ? (
        <>
          <p className="kit-text">
            <span className="kit-quiet">Promo code: </span>
            {referral.holderName}
            {referral.amountOff > 0 && <span className="kit-quiet"> · {tzs(referral.amountOff)} off</span>}
          </p>
          <p className="kit-quiet">{PROMO_NO_AGENT}</p>
        </>
      ) : (
        <p className="kit-text">
          {referral.agentName || (deleted && referral.holderName) ? (
            <>
              <span className="kit-quiet">Marketing Agent: </span>
              {referral.agentName ?? referral.holderName}
            </>
          ) : (
            <span className="kit-quiet">
              No Marketing Agent or Promo code has this code. Correct it if the family can check it.
            </span>
          )}
        </p>
      )}
    </div>
  )
}

function Fee({ referral, current }: { referral: LeadReferral; current: LeadInterview | null }) {
  const line = referralFeeLine(referral, current)
  return (
    <CardPart>
      <FieldHint>{line.label}</FieldHint>
      <p className="kit-text">
        <span className="font-semibold" aria-label={line.label}>
          {line.amount}
        </span>
        {line.note && <span className="kit-quiet"> · {line.note}</span>}
      </p>
      {line.pending && <FieldHint>The discount applies once the Manager approves the agent.</FieldHint>}
    </CardPart>
  )
}
