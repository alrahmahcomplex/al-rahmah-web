import type { Metadata } from "next"
import type { ComponentProps } from "react"

import { Bento, ButtonLink, Card, Note, PageStack, pageTitle } from "@/components/kit"
import { declinedReasonsFor, marksAllowed } from "@/lib/services/lead-closure"
import { getLead, isClosed } from "@/lib/services/leads"
import { getLeadImportMark } from "@/lib/services/student-import"
import { getLeadStatusSince } from "@/lib/services/system-audit"
import { getLeadAccess } from "@/lib/services/lead-access"
import { createClient } from "@/utils/supabase/server"

import { enrollmentsBackHref } from "../../../enrollments/record-link"
import { interviewsBackHref } from "../../../interviews/record-link"
import { applicantsBackHref } from "../../record-link"
import { custodianFamilyHref } from "../../../family/model"
import { custodianHasOthers } from "../../../family/reads"
import { accessNeeds, opensStudentPage } from "../../../no-access/needs"
import { MissingStudent, StudentNoAccessPage } from "../../../no-access/student"
import { requireStaff } from "../../../session"
import { ClosedLeadBanner } from "../closed-lead-banner"
import { CurrentStudentPage } from "../current-student-page"
import { LeadHeader } from "../lead-header"
import { LeadTabs } from "../lead-tabs"
import { mayDelete } from "../../../_delete-records/words"
import { LeadMoreMenu } from "../lead-more-menu"
import { NextStepCard } from "../next-step-card"
import { LEAD_PANELS } from "../panels"
import { canRaiseReopening } from "../reopening-outcome"
import { nobodyHasAsked } from "../reopening-section"
import { leadTab } from "../tabs"

export const metadata: Metadata = {
  title: pageTitle("Application"),
}

export default async function LeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string | string[]; from?: string | string[]; do?: string | string[] }>
}) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) return <StudentNoAccessPage title="Application" needs={accessNeeds(staff)} />

  const [{ id }, { tab: tabParam, from, do: doParam }] = await Promise.all([params, searchParams])
  // Opened from the Interviews list's side sheet: Back goes to that list when the page was opened directly.
  const backToInterviews = interviewsBackHref(from)
  // Or from the Applicants list's, with its filters.
  const backToApplicants = applicantsBackHref(from)
  // Or from the Enrollments list's.
  const backToEnrollments = enrollmentsBackHref(from, staff.permissions.includes("payments.view"))
  const backTo = backToInterviews
    ? { label: "Interviews", href: backToInterviews }
    : backToApplicants
      ? { label: "Applicants", href: backToApplicants }
      : backToEnrollments
        ? { label: "Enrollments", href: backToEnrollments }
        : null
  // The tabs carry the list along.
  const listFrom = backTo ? (Array.isArray(from) ? from[0] : from) : undefined
  const tab = leadTab(tabParam)
  const supabase = await createClient()
  const [lead, statusSince, importMark] = await Promise.all([
    getLead(supabase, id),
    getLeadStatusSince(supabase, id),
    getLeadImportMark(supabase, id),
  ])
  if (!lead.ok && lead.error === "not-found") return <MissingStudent viewer={staff} title="Application" access={getLeadAccess(supabase, id)} />
  if (!lead.ok) {
    return (
      <Note tone="bad" role="alert">This application could not be loaded. Try again in a moment.</Note>
    )
  }

  const open = !isClosed(lead.data)
  const canRequestReopening = !open && canRaiseReopening(staff.permissions)

  // A current student has their own, smaller page (#581, v24).
  if (lead.data.currentStudent) {
    const sheet = Array.isArray(doParam) ? doParam[0] : doParam
    return (
      <CurrentStudentPage
        lead={lead.data}
        staff={staff}
        tab={tab}
        back={backTo?.href}
        listFrom={listFrom}
        opening={sheet === "move" || sheet === "remove" ? sheet : null}
        canRequestReopening={canRequestReopening && (await nobodyHasAsked(lead.data.id))}
      />
    )
  }

  // A mark is the one change a closed lead takes, so Mark inactive and Archive
  // follow the lead's mark rather than `open`.
  const marks = staff.permissions.includes("leads.close") ? marksAllowed(lead.data.closure) : []

  return (
    <PageStack>
      <LeadHeader
        lead={lead.data}
        back={backTo?.href ?? "/staff/applicants"}
        statusSince={statusSince.ok ? statusSince.data : undefined}
        canViewHistory={staff.permissions.includes("audit.view")}
        importMark={importMark.ok ? importMark.data : undefined}
        family={<FamilyButton leadId={lead.data.id} contactId={lead.data.contact?.id} />}
        more={
          <MoreMenu
            lead={{
              id: lead.data.id,
              studentName: lead.data.studentName,
              admissionNumber: lead.data.admissionNumber,
              status: lead.data.status,
            }}
            declineReasons={open && staff.permissions.includes("leads.decline") ? declinedReasonsFor(staff.permissions) : null}
            marks={marks}
            canRequestReopening={canRequestReopening}
            canDelete={mayDelete(staff.permissions, "student")}
          />
        }
      />

      {open ? (
        <NextStepCard lead={lead.data} staff={staff} tab={tab} />
      ) : (
        <ClosedLeadBanner lead={lead.data} canRequestReopening={canRequestReopening} />
      )}

      <LeadTabs leadId={lead.data.id} tab={tab} from={listFrom} />

      <Bento columns={2}>
        {LEAD_PANELS.filter((panel) => panel.tab === tab && (open || panel.readOnlyWhenClosed)).map(
          ({ key, wide, Panel }) => (
            <Card key={key} stack data-bento={wide ? "full" : undefined}>
              <Panel lead={lead.data} staff={staff} open={open} />
            </Card>
          ),
        )}
      </Bento>
    </PageStack>
  )
}

// The More menu, once it knows whether anyone has asked to reopen the lead. Its
// own component, so that read runs beside the Next step and the panels'
// reads instead of before them.
async function MoreMenu({ canRequestReopening, ...menu }: ComponentProps<typeof LeadMoreMenu>) {
  return <LeadMoreMenu {...menu} canRequestReopening={canRequestReopening && (await nobodyHasAsked(menu.lead.id))} />
}

// Family at the top of the record (#514, prototype v2): every child on this
// student's custodian, on one page. Only when the custodian has another child.
async function FamilyButton({ leadId, contactId }: { leadId: string; contactId: string | undefined }) {
  if (!(await custodianHasOthers(leadId, contactId))) return null
  return (
    <ButtonLink href={custodianFamilyHref(leadId)} variant="ghost" size="small" icon="applicants">
      Family
    </ButtonLink>
  )
}
