import { Bento, ButtonLink, Card, CardStack, KeyValueList, Note, PageStack, RecordHeader, StatusChip, StepCard, Tag } from "@/components/kit"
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
import { readFee } from "./lead-reads"
import { RECORD_STEPS } from "./lead-header"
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
    <CardStack as="section" aria-labelledby="lead-student">
      <h2 id="lead-student" className="kit-card-title">
        Student
      </h2>
      <KeyValueList
        items={[
          { key: "Class", value: lead.className },
          { key: "Enrollment year", value: String(lead.enrollmentYear) },
          { key: "Day or boarding", value: lead.dayOrBoarding },
          { key: "Boy or girl", value: lead.gender ?? <span className="kit-quiet">Not given</span> },
          ...(place ? [{ key: "Seat", value: place }] : []),
        ]}
      />
    </CardStack>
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
async function RecordFeeCard({ lead, staff, listFrom }: { lead: Lead; staff: StaffMember; listFrom?: string }) {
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
    <StepCard aria-label="Record the School fee" title="Record the School fee" caption={line}>
      {due && staff.permissions.includes("payments.record") && (
        <ButtonLink href={leadTabHref(lead.id, "school-fee", "lead-school-fee", listFrom)} icon="fees">
          Record a payment
        </ButtonLink>
      )}
    </StepCard>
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
  back,
  listFrom,
  opening,
  canRequestReopening,
}: {
  lead: Lead
  staff: StaffMember
  tab: LeadTab
  // The list the page was opened from, such as Enrollments; without one there is no Back.
  back?: string
  // That list as the address holds it, which the tabs and Record a payment carry along.
  listFrom?: string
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
    <PageStack>
      <RecordHeader
        back={back ? { fallback: back, within: "/staff", pageParams: RECORD_STEPS } : undefined}
        initials={firstLastInitials(lead.studentName)}
        title={name}
        chips={
          <>
            <Tag tone="line">Current student</Tag>
            {chip && <Tag tone={chip.tone}>{chip.label}</Tag>}
            {open && <LostSeatTags leadId={lead.id} />}
            {!open && <StatusChip status={lead.closure ?? lead.status} />}
          </>
        }
        number={lead.admissionNumber}
        facts={[lead.className, lead.enrollmentYear, lead.dayOrBoarding, from.ok && from.data && movedUpLine(from.data)]}
        actions={
          <>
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
          </>
        }
      />

      {open ? <RecordFeeCard lead={lead} staff={staff} listFrom={listFrom} /> : <ClosedLeadBanner lead={lead} canRequestReopening={canRequestReopening} />}

      <LeadTabs leadId={lead.id} tab={shown} from={listFrom} only={CURRENT_STUDENT_TABS} short />

      {!from.ok && (
        <Note tone="bad" role="alert">
          Some of this record could not be loaded. Try again in a moment.
        </Note>
      )}

      <Bento columns={2}>
        {PANELS.filter((panel) => panel.tab === shown).map(({ key, wide, Panel }) => (
          <Card key={key} stack data-bento={wide ? "full" : undefined}>
            <Panel lead={lead} staff={staff} open={open} seat={seat} />
          </Card>
        ))}
      </Bento>
    </PageStack>
  )
}
