import { Bento, ButtonLink, KeyValueList, Note, StatusChip, Tag } from "@/components/kit"
import { firstLastInitials } from "@/lib/format"
import { getMovedUpFrom } from "@/lib/services/current-students"
import { getLeadFamily, isClosed, listContactChildren, type Lead } from "@/lib/services/leads"
import type { StaffMember } from "@/lib/services/staff-auth"
import { getSeatOutlook, streamName, type SeatOutlook } from "@/lib/services/streams"
import { createClient } from "@/utils/supabase/server"

import { paidLine } from "../../seats/seat-map-words"
import { mayDelete } from "../../_delete-records/words"
import { ClosedLeadBanner } from "./closed-lead-banner"
import { CurrentStudentParent } from "./current-student-parent"
import { schoolsSeen } from "../../no-access/needs"
import { CurrentStudentActions, type CurrentStudentSheet } from "./current-student-sheets"
import { CURRENT_STUDENT_TABS, currentStudentTab, movedUpLine, seatChip } from "./current-student-words"
import { FamilySection } from "./family-section"
import { LEAD_CARD } from "./lead-card"
import { readFee } from "./lead-reads"
import { LeadMoreMenu } from "./lead-more-menu"
import { LeadTabs } from "./lead-tabs"
import { LostSeatTags } from "./lost-seat-tags"
import { FeeSummaryPanel } from "./overview-panels"
import { LEAD_PANELS, type LeadPanelProps } from "./panels"
import { leadTabHref, type LeadTab } from "./tabs"

import "./lead.css"

// The current student's page (#581, prototype Class Seat Map v24, view
// "Current student"): the application page with less on it. No interview,
// no follow-ups, no visit: the School fee is the one thing to do. Move to
// another class and Remove from the year are for staff with
// current_students.manage; the database checks it again.

async function readSeat(lead: Lead, seesPayments: boolean) {
  if (!seesPayments) return null
  const read = await getSeatOutlook(await createClient(), lead.id)
  return read.ok ? read.data : null
}

function StudentCard({ lead, seat }: { lead: Lead; seat: SeatOutlook | null }) {
  const place = seat?.placed ? streamName(seat.placed.className, seat.placed.label, seat.placed.takes) : seat?.waiting ? "Waiting for a stream" : null
  return (
    <section aria-labelledby="lead-student" className="lr-card">
      <h2 id="lead-student" className="kit-card-title">
        Student
      </h2>
      <KeyValueList
        items={[
          { key: "Class", value: lead.className },
          { key: "Enrollment year", value: String(lead.enrollmentYear) },
          { key: "Day or boarding", value: lead.dayOrBoarding },
          { key: "Boy or girl", value: lead.gender ?? <span className="lr-quiet">Not given</span> },
          ...(place ? [{ key: "Seat", value: place }] : []),
        ]}
      />
    </section>
  )
}

async function ParentCard({ lead, staff, open }: LeadPanelProps) {
  const canEdit = open && staff.permissions.includes("leads.edit")
  // The other children a change to this parent reaches. Unread, Change is not offered, so a change is never made unwarned.
  const children = canEdit && lead.contact ? await listContactChildren(await createClient(), lead.contact.id) : null
  const siblings = children?.ok ? children.data.filter((child) => child.id !== lead.id) : []
  return <CurrentStudentParent lead={lead} siblings={siblings} canEdit={canEdit && (lead.contact === null || children?.ok === true)} />
}

// The Family card, only while a parent's number waits on a Family on file for staff to confirm or reject.
async function PendingFamily({ lead, staff, open }: LeadPanelProps) {
  if (!lead.contact) return null
  const family = await getLeadFamily(await createClient(), lead.id)
  // Unread, the card shows with its own "could not be loaded", never as if nothing waits.
  if (family.ok && !family.data.pendingMatch) return null
  return <FamilySection leadId={lead.id} studentName={lead.studentName} canEdit={open && staff.permissions.includes("leads.edit")} />
}

// What is paid towards the year's fee, and Record a payment for staff who may.
async function RecordFeeCard({ lead, staff }: { lead: Lead; staff: StaffMember }) {
  if (!staff.permissions.includes("payments.view")) return null
  const fee = await readFee(lead.id)
  const line = !fee.ok
    ? "The School fee could not be loaded. Try again in a moment."
    : fee.data.kind === "no-schedule"
      ? `No fee schedule for ${fee.data.year} yet.`
      : paidLine({ paid: fee.data.totalPaid, schoolFee: fee.data.schoolFee }, lead.enrollmentYear)
  // Something left to pay, or a waived fee whose Fee waived payment is not recorded yet (no Seat priority).
  const due = fee.ok && fee.data.kind === "fee" && (fee.data.balance > 0 || fee.data.priority === null)
  return (
    <section aria-label="Record the School fee" className={`${LEAD_CARD} lr-step`}>
      <div>
        <h2 className="kit-card-title">Record the School fee</h2>
        <p className="kit-card-cap">{line}</p>
      </div>
      {due && staff.permissions.includes("payments.record") && (
        <ButtonLink href={leadTabHref(lead.id, "school-fee", "lead-school-fee")} icon="fees">
          Record a payment
        </ButtonLink>
      )}
    </section>
  )
}

type Panel = { key: string; tab: LeadTab; wide?: true; Panel: (props: LeadPanelProps & { seat: SeatOutlook | null }) => React.ReactNode | Promise<React.ReactNode> }

const shared = (key: string): Panel => {
  const panel = LEAD_PANELS.find((each) => each.key === key)
  if (!panel) throw new Error(`No lead panel ${key}`)
  return { key: panel.key, tab: panel.tab, wide: panel.wide, Panel: panel.Panel }
}

// The panels, tab by tab. Every one is still readable once the student is removed: their actions follow `open`.
const PANELS: readonly Panel[] = [
  // A removed student's reopening request and its history, as on any closed application.
  shared("reopenings"),
  shared("reopened"),
  { key: "student", tab: "overview", Panel: ({ lead, seat }) => <StudentCard lead={lead} seat={seat} /> },
  { key: "parent", tab: "overview", Panel: ParentCard },
  { key: "family", tab: "overview", Panel: PendingFamily },
  { key: "fee-summary", tab: "overview", Panel: (props) => <FeeSummaryPanel {...props} link={false} /> },
  // A student on Lost seats who paid: Refund the parent, as on any application (#590).
  shared("refund"),
  shared("school-fee"),
  shared("discounts"),
]

export async function CurrentStudentPage({
  lead,
  staff,
  tab,
  opening,
  canRequestReopening,
}: {
  lead: Lead
  staff: StaffMember
  tab: LeadTab
  // A sheet to open at once, from a seat's popover on the stream page.
  opening: CurrentStudentSheet | null
  canRequestReopening: boolean
}) {
  const open = !isClosed(lead)
  const shown = currentStudentTab(tab)
  const [from, seat] = await Promise.all([getMovedUpFrom(await createClient(), lead.id), readSeat(lead, staff.permissions.includes("payments.view"))])
  const name = lead.studentName.toUpperCase()
  const chip = open && seat ? seatChip(seat) : null
  const mayManage = open && staff.permissions.includes("current_students.manage")

  return (
    <div className="lr-page">
      <header className="lr-head">
        <div className="lr-head-who">
          <span aria-hidden="true" className="lr-firstLastInitials">
            {firstLastInitials(lead.studentName)}
          </span>
          <div className="min-w-0">
            <div className="lr-head-title">
              <h1 className="kit-ph-title">{name}</h1>
              <Tag tone="line">Current student</Tag>
              {chip && <Tag tone={chip.tone}>{chip.label}</Tag>}
              {open && <LostSeatTags leadId={lead.id} />}
              {!open && <StatusChip status={lead.closure ?? lead.status} />}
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
              {from.ok && from.data && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{movedUpLine(from.data)}</span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="lr-head-act">
          {staff.permissions.includes("audit.view") && (
            <ButtonLink href={`/staff/applicants/${lead.id}/history`} variant="ghost" size="small" icon="audit">
              History
            </ButtonLink>
          )}
          {mayManage && <CurrentStudentActions leadId={lead.id} name={name} className={lead.className} year={lead.enrollmentYear} opening={opening} sees={schoolsSeen(staff)} />}
          {/* More holds Delete only on a current student's page (#648). */}
          <LeadMoreMenu
            lead={{ id: lead.id, studentName: lead.studentName, admissionNumber: lead.admissionNumber, status: lead.status }}
            declineReasons={null}
            marks={[]}
            canRequestReopening={false}
            canDelete={mayDelete(staff.permissions, "student")}
          />
        </div>
      </header>

      {open ? <RecordFeeCard lead={lead} staff={staff} /> : <ClosedLeadBanner lead={lead} canRequestReopening={canRequestReopening} />}

      <div className="lr-tabs-short">
        <LeadTabs leadId={lead.id} tab={shown} only={CURRENT_STUDENT_TABS} />
      </div>

      {!from.ok && (
        <Note tone="bad" role="alert">
          Some of this record could not be loaded. Try again in a moment.
        </Note>
      )}

      <Bento columns={2}>
        {PANELS.filter((panel) => panel.tab === shown).map(({ key, wide, Panel }) => (
          <div key={key} className={LEAD_CARD} data-bento={wide ? "full" : undefined}>
            <Panel lead={lead} staff={staff} open={open} seat={seat} />
          </div>
        ))}
      </Bento>
    </div>
  )
}
