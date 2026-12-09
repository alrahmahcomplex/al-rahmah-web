import { InsetBox, KeyValueList, SubHeading } from "@/components/kit"
import { tzs } from "@/lib/format"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import type { LeadInterview } from "@/lib/services/interviews"


// The lead's earlier interviews, below its current one: after a retaken
// interview (#71), the first sitting with its own S/N, result, score and fee.
// Read-only: the current interview is the one staff work on.
export function EarlierInterviews({ interviews }: { interviews: readonly LeadInterview[] }) {
  if (interviews.length === 0) return null
  return (
    <div role="group" aria-labelledby="earlier-interviews" className="flex flex-col gap-2">
      <SubHeading id="earlier-interviews">
        Earlier {interviews.length === 1 ? "interview" : "interviews"}
      </SubHeading>
      <ul className="flex flex-col gap-2">
        {interviews.map((interview) => (
          <li key={interview.id}>
            <EarlierInterview interview={interview} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function EarlierInterview({ interview }: { interview: LeadInterview }) {
  const paid = interview.feeStatus === "Paid"
  return (
    <InsetBox as="article" aria-label={`S/N ${interview.serialNumber}, earlier interview`} className="gap-2 text-sm">
      <p className="kit-text">
        <span className="kit-quiet">S/N </span>
        <span className="kit-num font-semibold">{interview.serialNumber}</span>
        <span className="kit-quiet"> for {interview.enrollmentYear}</span>
      </p>
      <KeyValueList
        items={[
          { key: "Registered on", value: formatDate(tanzaniaToday(new Date(interview.registeredAt))) },
          ...(interview.result === null
            ? [{ key: "Result", value: "No result recorded" }]
            : [
                { key: "Interview date", value: interview.interviewDate && formatDate(interview.interviewDate) },
                { key: "Result", value: interview.result },
                { key: "Score", value: <>{interview.score}%</> },
              ]),
          {
            key: "Interview fee",
            value: <>{interview.feeStatus}, {tzs(interview.amount)}{paid ? " paid" : " to pay"}</>,
            reason: interview.discountApplied && "Includes the Referral code discount.",
          },
        ]}
      />
    </InsetBox>
  )
}
