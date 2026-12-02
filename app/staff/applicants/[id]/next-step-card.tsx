import { ButtonLink } from "@/components/kit"
import { nextStepText } from "@/lib/lead-next-step"
import { schoolLevelOf } from "@/lib/result-messages"
import { formatDate } from "@/lib/school-calendar"
import type { Lead } from "@/lib/services/leads"
import type { StaffMember } from "@/lib/services/staff-auth"

import { LEAD_CARD } from "./lead-card"
import { readInterviews } from "./lead-reads"
import { MarkAgreement } from "./mark-agreement"
import { readNextStep } from "./next-step-read"
import { RecordVisit } from "./record-visit"
import { LEAD_TABS, leadTabHref, type LeadTab } from "./tabs"

// The one thing that should happen next on an open lead (lib/lead-next-step),
// under the header. Its button takes staff who may do it to the tab where it
// is done; anyone else gets a plain link to that tab, unless it is the tab
// already open. Record visit and Mark agreement signed work in place here.
export async function NextStepCard({
  lead,
  staff,
  tab,
}: {
  lead: Lead
  staff: StaffMember
  // The tab open below the card.
  tab: LeadTab
}) {
  const canMarkAgreement = staff.permissions.includes("agreements.mark")
  // The current interview, for a head of school's Mark agreement signed (below), read beside the step.
  const [step, interviews] = await Promise.all([readNextStep(lead), canMarkAgreement ? readInterviews(lead.id) : null])
  if (step?.kind === "closed") return null

  const text = step && nextStepText(step, formatDate, { canMarkAgreement, schoolLevel: schoolLevelOf(lead.className) })
  const action = text?.action ?? null
  const mayAct = action !== null && staff.permissions.includes(action.permission)
  const inPlace = step?.kind === "record-visit" || step?.kind === "sign-agreement"
  const link = action !== null && !inPlace && (mayAct || action.tab !== tab)
  // The current interview while it is Conditional with its agreement
  // unmarked, read only for a head of school. Its button is the step's own
  // while that is the step, and a secondary one when something else comes
  // first, such as a due follow-up or an enrolment by a payment taken before
  // the mark: the mark never stops a payment, so it can come after one.
  const current = interviews?.ok ? (interviews.data[0] ?? null) : null
  const agreementInterview = current?.result === "Conditional" && current.agreementSignedAt === null ? current.id : null

  return (
    <section
      id="lead-next-step"
      // A fixed name, so the step's wording never matches a panel's name.
      aria-label="Next step"
      className={`${LEAD_CARD} lr-step`}
    >
      <div>
        <h2 className="kit-card-title">{text ? `Next step: ${text.title}` : "Next step"}</h2>
        <p className="kit-card-cap">
          {text ? text.detail : "The next step could not be worked out. Try again in a moment."}
        </p>
      </div>
      {link && action && (
        <ButtonLink
          href={leadTabHref(lead.id, action.tab, action.anchor)}
          variant={mayAct ? "go" : "ghost"}
          chevron={mayAct}
        >
          {mayAct ? action.label : `Open ${LEAD_TABS.find((each) => each.key === action.tab)?.label}`}
        </ButtonLink>
      )}
      {canMarkAgreement && (
        <MarkAgreement
          key={lead.id}
          leadId={lead.id}
          interviewId={agreementInterview}
          offer={step?.kind === "sign-agreement" ? "step" : "secondary"}
        />
      )}
      {staff.permissions.includes("visits.record") && (
        // Mounted for everyone who may record visits, so its confirmation
        // outlasts the refresh that moves the step on. It offers its button
        // as the step's own action while Record visit is the step, and as a
        // secondary one on any other open Applied lead (#249).
        <RecordVisit
          key={lead.id}
          leadId={lead.id}
          offer={
            step?.kind === "record-visit"
              ? "step"
              : lead.status === "Applied" && lead.closure === null
                ? "secondary"
                : null
          }
        />
      )}
    </section>
  )
}
