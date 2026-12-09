import { EmptyState, FieldHint, InsetBox, KeyValueList, Note, ResultTag } from "@/components/kit"
import { tzs } from "@/lib/format"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import {
  getInterviewAgreement,
  getInterviewRegistration,
  getLeadInterviews,
  type InterviewAgreement,
  type LeadInterview,
} from "@/lib/services/interviews"
import type { Lead } from "@/lib/services/leads"
import { createClient } from "@/utils/supabase/server"


import { EarlierInterviews } from "./earlier-interviews"
import { InterviewFeeControl } from "./interview-fee"
import { InterviewResultEditor } from "./interview-result"
import { RegisterInterview } from "./register-interview"
import { ResultReleaseSection } from "./result-release-section"

// The lead's interview on the lead screen: its S/N once registered, its fee
// and whether it is paid, its result, score and Next action once recorded.
// Staff who record interviews on an open lead get Register for interview,
// Record result and Correct result; the Accountant gets Mark paid and Mark
// not paid. Everyone who may view the lead sees the panel, with its Result
// release section. After a retaken interview the current one comes first and
// earlier ones below it.
export async function InterviewSection({
  lead,
  canRecord,
  canMarkFee,
}: {
  lead: Lead
  canRecord: boolean
  canMarkFee: boolean
}) {
  const supabase = await createClient()
  const [interviews, registration] = await Promise.all([
    getLeadInterviews(supabase, lead.id),
    // The database says which registration the lead takes: first, retake, or none.
    canRecord ? getInterviewRegistration(supabase, lead.id) : null,
  ])
  const current = interviews.ok ? (interviews.data[0] ?? null) : null
  // Who marked a Conditional result's agreement signed, and when.
  const agreement =
    current?.result === "Conditional" && current.agreementSignedAt !== null
      ? await getInterviewAgreement(supabase, current.id)
      : null
  const kind = registration?.ok ? registration.data : null
  const canRegister = canRecord && interviews.ok && kind !== null

  return (
    <section aria-labelledby="lead-interview" className="kit-card-stack">
      <h2 id="lead-interview" className="kit-card-title">
        Interview
      </h2>
      {!interviews.ok ? (
        <Note tone="bad" role="alert">The interview could not be loaded. Try again in a moment.</Note>
      ) : current ? (
        <CurrentInterview
          interview={current}
          agreement={agreement?.ok ? agreement.data : null}
          leadId={lead.id}
          admissionNumber={lead.admissionNumber}
          canRecord={canRecord}
          canMarkFee={canMarkFee}
        />
      ) : (
        !canRegister && <EmptyState size="line" title="Not registered for interview." />
      )}
      {/* Slice 6: whether the current result can go to the family, and sending it. */}
      {interviews.ok && <ResultReleaseSection leadId={lead.id} />}
      {interviews.ok && <EarlierInterviews interviews={interviews.data.slice(1)} />}
      {canRecord && <RegisterInterview key={lead.id} leadId={lead.id} canRegister={canRegister} retake={kind === "retake"} />}
    </section>
  )
}

function CurrentInterview({
  interview,
  agreement,
  leadId,
  admissionNumber,
  canRecord,
  canMarkFee,
}: {
  interview: LeadInterview
  agreement: InterviewAgreement | null
  leadId: string
  admissionNumber: string
  canRecord: boolean
  canMarkFee: boolean
}) {
  const registeredOn = tanzaniaToday(new Date(interview.registeredAt))
  const paid = interview.feeStatus === "Paid"
  return (
    <InsetBox role="group" aria-label="Current interview">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="kit-quiet">Interview S/N</p>
        <p className="kit-num kit-strong text-2xl" aria-label="Interview S/N">
          {interview.serialNumber}
        </p>
        <p className="kit-text">for {interview.enrollmentYear}</p>
      </div>
      <FieldHint>
        The S/N is the place on the {interview.enrollmentYear} interview list. It is not the Admission Number, which
        stays {admissionNumber}.
      </FieldHint>
      <KeyValueList
        items={[
          { key: "Registered on", value: formatDate(registeredOn) },
          { key: "Interview fee", value: interview.feeStatus },
          // Live until the fee is Paid, then the amount locked at that moment.
          {
            key: paid ? "Amount paid" : "Amount to pay",
            value: <span>{tzs(interview.amount)}</span>,
            reason: [interview.discountApplied && "Includes the Referral code discount.", paid && "Locked when the fee was marked Paid."],
          },
          ...(interview.result === null
            ? [{ key: "Result", value: "No result yet" }]
            : [
                { key: "Interview date", value: interview.interviewDate && formatDate(interview.interviewDate) },
                { key: "Result", value: <ResultTag result={interview.result} /> },
                { key: "Score", value: <>{interview.score}%</> },
                { key: "Next action", value: interview.nextAction },
                ...(interview.result === "Conditional"
                  ? [
                      interview.agreementSignedAt === null
                        ? { key: "Agreement", value: "Not signed yet" }
                        : {
                            key: "Agreement",
                            value: <>Signed on {formatDate(tanzaniaToday(new Date(interview.agreementSignedAt)))}</>,
                            reason: agreement?.signedBy && <>marked by {agreement.signedBy}</>,
                          },
                    ]
                  : []),
              ]),
        ]}
      />
      {canMarkFee && (
        // Kept across the refresh after a change, so its confirmation stays.
        <InterviewFeeControl key={interview.id} leadId={leadId} interviewId={interview.id} feeStatus={interview.feeStatus} />
      )}
      {canRecord && (
        <InterviewResultEditor
          // Kept across the refresh after a save, so its confirmation stays.
          // The form reads the recorded values afresh each time it opens.
          key={interview.id}
          leadId={leadId}
          interview={{
            id: interview.id,
            registeredOn,
            interviewDate: interview.interviewDate,
            result: interview.result,
            score: interview.score,
          }}
        />
      )}
    </InsetBox>
  )
}
