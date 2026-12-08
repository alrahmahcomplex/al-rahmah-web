import type { ReactNode } from "react"

import { BackButton, ButtonLink, StatusChip, Tag } from "@/components/kit"
import { firstLastInitials } from "@/lib/format"
import { formatDate } from "@/lib/school-calendar"
import { isClosed, type Lead } from "@/lib/services/leads"
import type { LeadImportMark } from "@/lib/services/student-import"

import "./lead.css"
import { LostSeatTags } from "./lost-seat-tags"

// The record's own steps in the address: its tabs, and the list it was opened
// from, which the tabs carry along. Back passes them to the page before.
const RECORD_STEPS = ["tab", "from"] as const

// The top of the lead page: the round Back, who the student is and where the
// lead stands, with Family, History for the Super Admin and the More menu on
// the right.
export function LeadHeader({
  lead,
  back,
  statusSince,
  canViewHistory,
  importMark,
  family,
  more,
}: {
  lead: Lead
  // Where the round Back left of the name goes when the page was opened
  // directly (#514): the list the record was opened from, or Applicants.
  // Reached from a page of the app, it returns there.
  back: string
  // The day the status last changed (YYYY-MM-DD), which every lead reader
  // keeps once the history is the Super Admin's (#237).
  statusSince?: string
  // The full history is the Super Admin's alone (#237).
  canViewHistory: boolean
  // Whether the student import created the lead, and whether its Enrolled is
  // still the import's, with no payment recorded. Left out when unread.
  importMark?: LeadImportMark
  // The Family button, before History, when another child shares the custodian (#514).
  family?: ReactNode
  more: ReactNode
}) {
  return (
    <header className="lr-head">
      <div className="lr-head-who">
        <BackButton fallback={back} within="/staff" pageParams={RECORD_STEPS} className="kit-ph-back lr-back" />
        <span aria-hidden="true" className="lr-firstLastInitials">
          {firstLastInitials(lead.studentName)}
        </span>
        <div className="min-w-0">
          <div className="lr-head-title">
            <h1 className="kit-ph-title">{lead.studentName}</h1>
            <StatusChip status={lead.status} />
            {statusSince && <span className="lr-since">since {formatDate(statusSince)}</span>}
            {lead.closure && <StatusChip status={lead.closure} />}
            {!isClosed(lead) && <LostSeatTags leadId={lead.id} />}
            {lead.initiallyDeclined && <Tag tone="line">Initially declined</Tag>}
            {lead.returningFamily && <Tag tone="line">Returning family</Tag>}
            {importMark?.batch &&
              (importMark.enrolledByImport ? (
                <Tag tone="line">Enrolled · imported, payments not recorded</Tag>
              ) : (
                <Tag tone="line">Imported</Tag>
              ))}
          </div>
          <p className="lr-meta">
            <span className="lr-number" aria-label="Admission Number">
              {lead.admissionNumber}
            </span>
            <span aria-hidden="true">·</span>
            <span>{lead.className}</span>
            <span aria-hidden="true">·</span>
            <span>{lead.enrollmentYear}</span>
            <span aria-hidden="true">·</span>
            <span>{lead.dayOrBoarding}</span>
            <span aria-hidden="true">·</span>
            <span>{lead.visitDate ? `Visited ${formatDate(lead.visitDate)}` : "Not visited yet"}</span>
          </p>
        </div>
      </div>
      <div className="lr-head-act">
        {family}
        {canViewHistory && (
          <ButtonLink href={`/staff/applicants/${lead.id}/history`} variant="ghost" size="small" icon="audit">
            History
          </ButtonLink>
        )}
        {more}
      </div>
    </header>
  )
}
