import type { Metadata } from "next"

import { Card, Change, EmptyState, Note, PageHeader, PageStack, pageTitle, Timeline, Trail } from "@/components/kit"
import { tanzaniaTime } from "@/lib/school-calendar"
import { getLeadHistory } from "@/lib/services/audit"
import { getLeadFollowUps } from "@/lib/services/follow-ups"
import { getLead } from "@/lib/services/leads"
import { getLeadImportMark } from "@/lib/services/student-import"
import { createClient } from "@/utils/supabase/server"

import StaffForbidden from "../../../forbidden"
import StaffNotFound from "../../../not-found"
import { requireStaff } from "../../../session"
import "../lead.css"
import { describeLeadHistory, type DescribedEntry } from "./describe"
import "./history.css"

export const metadata: Metadata = {
  title: pageTitle("Application history"),
}

// Every change to a lead and to the parent or guardian it is or was linked
// to, newest first: who made it, when, and each field's old and new value.
// For the Super Admin alone (#237).
export default async function LeadHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("audit.view")) return <StaffForbidden title="History" thing="this application’s history" />

  const { id } = await params
  const supabase = await createClient()
  const [lead, history, followUps, importMark] = await Promise.all([
    getLead(supabase, id),
    getLeadHistory(supabase, id),
    getLeadFollowUps(supabase, id),
    getLeadImportMark(supabase, id),
  ])
  // The file an imported lead came from; without it the line still says the
  // import created the lead.
  const importFile = importMark.ok ? (importMark.data.batch?.fileName ?? null) : null
  if (!lead.ok && lead.error === "not-found") return <StaffNotFound />
  // Who made each recorded contact, by name alongside the contacts' names.
  const contactedBy = Object.fromEntries(
    (followUps.ok ? followUps.data.records : []).flatMap((record) =>
      record.contactedBy?.name ? [[record.contactedBy.id, record.contactedBy.name]] : [],
    ),
  )

  return (
    // The header keeps its own space below it, so the page gap starts after it.
    <div>
      <PageHeader
        title="History"
        back={{ fallback: `/staff/applicants/${id}`, within: "/staff" }}
        subtitle={
          lead.ok && (
            <>
              {lead.data.studentName} · <span className="kit-strong kit-num">{lead.data.admissionNumber}</span>
            </>
          )
        }
      />
      <PageStack>
        {!lead.ok || !history.ok ? (
          <Note tone="bad" role="alert">
            This application&apos;s history could not be loaded. Try again in a moment.
          </Note>
        ) : (
          <>
            {!followUps.ok && (
              <Note tone="wait" role="alert">
                The names of staff who made contacts could not be loaded, so some contact entries show an id. Reload to try
                again.
              </Note>
            )}
            <Card className="lh-card">
              <Entries
                entries={describeLeadHistory(history.data.entries, { ...contactedBy, ...history.data.contactNames }, importFile, {
                  leads: history.data.leadNames,
                  streams: history.data.streamNames,
                  streamOpenedAt: history.data.streamOpenedAt,
                })}
              />
            </Card>
          </>
        )}
      </PageStack>
    </div>
  )
}

function Entries({ entries }: { entries: DescribedEntry[] }) {
  // A plain line: none of the kit's empty pictures (no match, nothing due, no
  // request waiting) says "nothing has changed yet".
  if (entries.length === 0) return <EmptyState size="line" title="No changes yet." />

  return (
    <Timeline
      label="History"
      items={entries.map((entry) => ({
        key: entry.id,
        title: (
          <>
            {entry.actor} {entry.summary}
          </>
        ),
        meta: <time dateTime={entry.at}>{tanzaniaTime(entry.at)}</time>,
        children: (
          <>
            {entry.note && <p className="kit-small lh-note">{entry.note}</p>}
            {entry.changes.length > 0 && (
              <Trail>
                {entry.changes.map((change) => (
                  <li key={change.label} className="lh-change">
                    {change.label}:{" "}
                    {change.from !== null ? <Change was={change.from} now={change.to} /> : <span className="lh-to">{change.to}</span>}
                  </li>
                ))}
              </Trail>
            )}
          </>
        ),
      }))}
    />
  )
}
