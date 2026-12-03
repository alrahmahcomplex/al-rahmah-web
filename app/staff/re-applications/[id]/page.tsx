import type { Metadata } from "next"
import Link from "next/link"

import { Icon } from "@/components/icons"
import { ButtonLink, Card, Note, PageHeader, pageTitle, type TrailStep } from "@/components/kit"
import { getLeadFatherAndSchool } from "@/lib/services/lead-details"
import { getLead, isClosed, listContactChildren, type Lead } from "@/lib/services/leads"
import { getReApplicationAccess } from "@/lib/services/lead-access"
import { getReApplication, type ReApplication } from "@/lib/services/re-applications"
import { findReferralAgent } from "@/lib/services/referral"
import type { StaffMember } from "@/lib/services/staff-auth"
import { getLeadDetailsLastChanged } from "@/lib/services/system-audit"
import { createClient } from "@/utils/supabase/server"

import { closedState } from "../../applicants/[id]/closed-state"
import { canRaiseReopening } from "../../applicants/[id]/reopening-outcome"
import StaffNotFound from "../../not-found"
import { NoAccessPage } from "../../no-access/no-access-page"
import { accessNeeds, opensStudentPage } from "../../no-access/needs"
import { StudentNoAccessPage } from "../../no-access/student"
import { requireStaff } from "../../session"
import { differingText, when } from "../format"
import { LeadBadges } from "../lead-badges"
import "../re-applications.css"
import { compareFields, reopeningHref } from "./compare"
import { ComparisonTable, type ComparisonRow } from "./comparison-table"
import { MarkReviewed } from "./mark-reviewed"
import { NotThisChild } from "./not-this-child"

export const metadata: Metadata = {
  title: pageTitle("Re-application"),
}

// The list this page is reached from, before the student's name.
const TRAIL: readonly TrailStep[] = [{ label: "Re-applications", href: "/staff/re-applications" }]

// One re-application: the lead it names, what the family sent beside what the
// lead holds, and whether anyone has reviewed it. Staff with leads.edit mark
// it reviewed from the header, on a closed lead too, since the review changes
// the re-application, not the lead. On an open lead they Apply what differs; a
// closed one offers Request reopening instead. Drawn in the new shell (#328);
// laid out as prototype XscvDpZzbCKhQWiPZ8W8oD v2.
export default async function ReApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) {
    return (
      <NoAccessPage
        title="Re-application"
        thing="re-applications"
        page="re_applications"
        needs={accessNeeds(staff)}
        unavailable={
          <Note tone="bad" role="alert">
            This re-application could not be loaded. Try again in a moment.
          </Note>
        }
      />
    )
  }

  const { id } = await params
  const supabase = await createClient()
  const reApplication = await getReApplication(supabase, id)
  if (!reApplication.ok && reApplication.error === "not-found") return <MissingReApplication id={id} />
  if (!reApplication.ok) {
    return (
      <>
        <PageHeader title="Re-application" trail={TRAIL} />
        <Note tone="bad" role="alert">
          This re-application could not be loaded. Try again in a moment.
        </Note>
      </>
    )
  }

  const entry = reApplication.data
  const canReview = entry.reviewedAt === null && staff.permissions.includes("leads.edit")
  const closed = isClosed(entry)

  const differing = entry.differingFields.length
  return (
    <>
      <PageHeader
        title={entry.studentName}
        trail={TRAIL}
        tags={<LeadBadges status={entry.status} closure={entry.closure} />}
        subtitle={
          <span className="ra-facts">
            <Link href={`/staff/applicants/${entry.leadId}`} className="ra-number" aria-label={`Admission Number ${entry.admissionNumber}`}>
              {entry.admissionNumber}
            </Link>
            <span aria-hidden="true">·</span>
            <span>
              Arrived <time dateTime={entry.receivedAt}>{when(entry.receivedAt)}</time>
            </span>
            <span aria-hidden="true">·</span>
            <span className={differing > 0 ? "ra-differs" : undefined}>{differingText(differing)}</span>
          </span>
        }
        actions={
          entry.reviewedAt ? (
            <span className="ra-reviewed">
              <Icon name="check" size={16} />
              <span>
                Reviewed by {entry.reviewedBy ?? "Unknown"} · <time dateTime={entry.reviewedAt}>{when(entry.reviewedAt)}</time>
              </span>
            </span>
          ) : (
            canReview && <MarkReviewed reApplicationId={entry.id} />
          )
        }
      />

      <div className="ra-stack">
        {entry.matchedBy === "name" && <MatchedByName entry={entry} staff={staff} />}
        {closed && <ClosedLead entry={entry} staff={staff} quiet={canReview} />}
        <Comparison entry={entry} staff={staff} />
      </div>
    </>
  )
}

// A form matched to a current student with no parent on file, by full name,
// class and year (#590; prototype Seat Map Build 2 v3). Not this child makes a
// new application from it, once, while the student still has no parent on
// file; afterwards the card links that application (the owner's words,
// 2026-12-01).
async function MatchedByName({ entry, staff }: { entry: ReApplication; staff: StaffMember }) {
  let offer = false
  if (!entry.notThisChild && staff.permissions.includes("leads.edit")) {
    const lead = await getLead(await createClient(), entry.leadId)
    offer = lead.ok && lead.data.contact === null
  }
  return (
    <Card title="Matched by name">
      <p className="ra-text ra-quiet">The student had no parent on file, so the form was matched by full name, class and year.</p>
      {entry.notThisChild ? (
        <p className="ra-text">
          New application:{" "}
          <Link href={`/staff/applicants/${entry.notThisChild.leadId}`} className="ra-number">
            {entry.notThisChild.admissionNumber}
          </Link>
        </p>
      ) : (
        offer && <NotThisChild reApplicationId={entry.id} />
      )}
    </Card>
  )
}

// A Declined, Inactive or Archived lead is read-only, so nothing the family
// sent can be applied until a Manager approves reopening it. Request
// reopening is the screen's next step unless Mark reviewed is there too
// (`quiet`), which keeps the one orange button (The One Invitation Rule).
function ClosedLead({ entry, staff, quiet }: { entry: ReApplication; staff: StaffMember; quiet: boolean }) {
  const title = `This application is ${closedState(entry)}`
  return (
    <Card title={title}>
      <p className="ra-text">
        A closed application is read-only, so what the family sent can&apos;t be applied. To work on it again, it has to be
        reopened, and a Manager approves that.
      </p>
      {canRaiseReopening(staff.permissions) && (
        <div className="ra-act">
          <ButtonLink href={reopeningHref(entry.leadId, entry.id)} size="small" variant={quiet ? "ghost" : undefined}>
            Request reopening
          </ButtonLink>
        </div>
      )}
    </Card>
  )
}

// Whether a Marketing Agent holds the Discount code the family sent: only
// then can Apply make it the lead's Referral code. Null when no code was sent
// or the check failed, which offers no Apply either.
type SentCode = { recognised: boolean } | null

const CONTACT_FIELDS = new Set(["contact_name", "relationship", "relationship_description", "phone", "whatsapp"])

// What the lead holds now beside what the family sent, field by field. The
// fields that differed on arrival are tagged, as many as the queue counts; on
// an open lead staff with leads.edit Apply each one.
async function Comparison({ entry, staff }: { entry: ReApplication; staff: StaffMember }) {
  const supabase = await createClient()
  const sentCode = entry.submitted.discountCode
  const [lead, details, agent, lastChanged] = await Promise.all([
    getLead(supabase, entry.leadId),
    getLeadFatherAndSchool(supabase, entry.leadId),
    sentCode ? findReferralAgent(supabase, sentCode) : null,
    getLeadDetailsLastChanged(supabase, entry.leadId),
  ])
  const codeCheck: SentCode = agent?.ok ? { recognised: agent.data !== null } : null

  let body: React.ReactNode
  if (!lead.ok || !details.ok) {
    body = (
      <Note tone="bad" role="alert">
        The application could not be loaded to compare. Try again in a moment.
      </Note>
    )
  } else {
    // Nothing of a form staff said was another child's is applied (#590).
    const canApply = !isClosed(lead.data) && staff.permissions.includes("leads.edit") && !entry.notThisChild
    // The children a contact change would also reach. If they can't be
    // listed, a contact field can't be applied, so it is never applied
    // unwarned. A current student with no parent on file reaches no one
    // else: Apply gives them the parent the form sent (#590).
    const children = !canApply
      ? null
      : lead.data.contact
        ? await listContactChildren(supabase, lead.data.contact.id)
        : { ok: true as const, data: [] }
    body = (
      <ComparisonBody
        entry={entry}
        lead={lead.data}
        leadFather={details.data.fatherFullName}
        sentCode={codeCheck}
        canApply={canApply}
        contactChildren={children?.ok ? children.data : null}
        lastChanged={lastChanged.ok ? lastChanged.data : null}
      />
    )
  }

  // The heading is plain, not the card's title: the table's own scroll area
  // is already a region with this name, and two would repeat the landmark.
  return (
    <Card>
      <h2 id="re-application-compare" className="kit-card-title">
        Compared with the application
      </h2>
      {body}
    </Card>
  )
}

function ComparisonBody({
  entry,
  lead,
  leadFather,
  sentCode,
  canApply,
  contactChildren,
  lastChanged,
}: {
  entry: ReApplication
  lead: Lead
  // The lead's father's full name now; null when none is recorded.
  leadFather: string | null
  sentCode: SentCode
  canApply: boolean
  contactChildren: { id: string; admissionNumber: string }[] | null
  // When the compared details last changed on the lead; null when unread.
  lastChanged: string | null
}) {
  const compared = compareFields(lead, entry.submitted, entry.differingFields, entry.leadReferralCode, leadFather)
  const siblings = contactChildren?.filter((child) => child.id !== lead.id) ?? []
  const childIds = contactChildren?.map((child) => child.id) ?? []
  const contactApplies = canApply && compared.some((row) => CONTACT_FIELDS.has(row.field) && row.differed && !row.matchesNow)

  const rows: ComparisonRow[] = compared.map((row) => {
    const contactField = CONTACT_FIELDS.has(row.field)
    const codeField = row.field === "discount_code"
    return {
      ...row,
      applicable:
        row.differed &&
        !row.matchesNow &&
        (!contactField || contactChildren !== null) &&
        (!codeField || sentCode?.recognised === true),
      codeNote: codeField && row.differed && !row.matchesNow ? codeNote(sentCode) : null,
      contactChildren: contactField ? childIds : [],
    }
  })

  return (
    <div className="ra-compare">
      {contactApplies && siblings.length > 0 && (
        <p className="ra-text ra-quiet">
          A parent or guardian change also reaches{" "}
          {siblings.map((child, index) => (
            <span key={child.id}>
              {index > 0 && ", "}
              <span className="ra-mono">{child.admissionNumber}</span>
            </span>
          ))}
          , who {siblings.length === 1 ? "shares" : "share"} this contact.
        </p>
      )}
      <ComparisonTable
        reApplicationId={entry.id}
        dates={{
          lastChanged: lastChanged && when(lastChanged),
          arrived: when(entry.receivedAt),
          older: lastChanged === null ? null : Date.parse(lastChanged) < Date.parse(entry.receivedAt) ? "application" : "form",
        }}
        rows={rows}
        canApply={canApply}
        father={{
          leadId: lead.id,
          studentName: lead.studentName,
          enrolled: lead.status === "Enrolled",
          pronoun: lead.gender === "Girl" ? "She" : lead.gender === "Boy" ? "He" : null,
        }}
      />
    </div>
  )
}

// Why a Discount code the family sent offers no Apply.
function codeNote(sentCode: SentCode): string | null {
  if (sentCode?.recognised) return null
  return sentCode
    ? "No Marketing Agent has this code, so it can't be applied."
    : "Whether an agent has this code could not be checked. Reload the page to try again."
}

// A re-application the page read nothing for: No access when its student is
// in a school the viewer can't see, asking for that school; otherwise not found.
async function MissingReApplication({ id }: { id: string }) {
  const [staff, supabase] = await Promise.all([requireStaff(), createClient()])
  const access = await getReApplicationAccess(supabase, id)
  if ("school" in access) return <StudentNoAccessPage title="Re-application" needs={accessNeeds(staff, { schools: [access.school] })} />
  if (!access.ok && access.error === "unavailable") {
    return (
      <Note tone="bad" role="alert">
        This re-application could not be loaded. Try again in a moment.
      </Note>
    )
  }
  return <StaffNotFound />
}
