import { Change, CompactItem, CompactList, FieldStack, LoadingLine, Note, ReadOut, TextLinkTo } from "@/components/kit"
import { tzs } from "@/lib/format"
import type { FeeImpactFamily } from "@/lib/services/marketing-agents"

import { familyLine, feeImpactLine } from "./outcome"
import "./agents.css"

export type ImpactState = { status: "loading" } | { status: "ready"; families: FeeImpactFamily[] } | { status: "refused"; message: string }

// The fee-impact part of the status and Recreate dialogs: how many families'
// interview fee the change moves, the list, and a Swahili line to read to them.
export function FeeImpact({ impact }: { impact: ImpactState }) {
  const families = impact.status === "ready" ? impact.families : []
  return (
    <FieldStack role="region" aria-label="Fee impact" aria-busy={impact.status === "loading"}>
      {impact.status === "loading" && <LoadingLine>Finding the families this changes…</LoadingLine>}
      {impact.status === "refused" && (
        <Note tone="bad" role="alert">
          {impact.message}
        </Note>
      )}
      {impact.status === "ready" && (
        <>
          <p className="kit-text kit-strong">{feeImpactLine(families.length)}</p>
          {families.length > 0 && (
            <>
              <CompactList label="Families not yet Paid">
                {families.map((family) => (
                  <CompactItem
                    key={family.leadId}
                    title={
                      <>
                        <span className="kit-strong">{family.studentName}</span>{" "}
                        <span className="kit-meta">
                          · {family.admissionNumber} · {family.className}
                        </span>
                      </>
                    }
                    caption={
                      <>
                        {family.contactName} ·{" "}
                        <TextLinkTo inText href={`tel:${family.contactPhone}`}>
                          {family.contactPhone}
                        </TextLinkTo>{" "}
                        · <Change was={tzs(family.feeNow)} now={tzs(family.feeAfter)} />
                      </>
                    }
                  />
                ))}
              </CompactList>
              <ReadOut label="Read this to each family:" lang="sw">
                {familyLine(families[0])}
              </ReadOut>
            </>
          )}
        </>
      )}
    </FieldStack>
  )
}
