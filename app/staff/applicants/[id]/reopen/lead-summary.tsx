import type { ReactNode } from "react"

import { Bento, Card, CardHead } from "@/components/kit"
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
        <Card aria-labelledby="lead-student" className="kit-card-stack">
          <CardHead titleId="lead-student" title="Student" />
          <Details rows={studentRows(lead)} />
        </Card>
        <Card aria-labelledby="lead-parent" className="kit-card-stack">
          <CardHead titleId="lead-parent" title="Parent or guardian" />
          <Details rows={parentRows(lead)} />
        </Card>
      </Bento>
    </>
  )
}
