import type { ReactNode } from "react"

import { Bento, Card, CardHead, CardStack } from "@/components/kit"
import type { Lead } from "@/lib/services/leads"

import { LeadHeader } from "../lead-header"
import { parentRows, studentRows } from "../lead-rows"
import { Details } from "../lead-summary"

// The lead as read-only cards for the reopening hand-off: the lead record's
// header, the step it offers, then the student and the parent or guardian,
// the same rows the lead page's Overview cards show.
export function LeadSummary({ lead, back, nextStep }: { lead: Lead; back: string; nextStep?: ReactNode }) {
  return (
    <>
      <LeadHeader lead={lead} back={back} canViewHistory={false} more={null} />

      {nextStep}

      <Bento columns={2}>
        <Card stack aria-labelledby="lead-student">
          <CardHead titleId="lead-student" title="Student" />
          <Details rows={studentRows(lead)} />
        </Card>
        <Card stack aria-labelledby="lead-parent">
          <CardHead titleId="lead-parent" title="Parent or guardian" />
          <Details rows={parentRows(lead)} />
        </Card>
      </Bento>
    </>
  )
}
