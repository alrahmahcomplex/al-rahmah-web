import type { Metadata } from "next"
import Link from "next/link"
import { Button, Card, EmptyState, Field, Note, PageHeader, pageTitle } from "@/components/kit"
import { currentAdmissionYear } from "@/lib/school-calendar"
import { countInvitedFamilies } from "@/lib/services/group-invitations"
import { listGroupLinks } from "@/lib/services/group-links"
import { findYearRecordId } from "@/lib/services/record-delete"
import { createClient } from "@/utils/supabase/server"
import { DeleteRecordButton } from "../_delete-records/delete-sheet"
import { mayDelete } from "../_delete-records/words"
import StaffForbidden from "../forbidden"
import { requireStaff } from "../session"
import { familiesInvitedText, familiesWarning } from "./families-text"
import { LinkForm } from "./link-form"
import "../agents/agents.css"

export const metadata: Metadata = { title: pageTitle("WhatsApp groups") }

export default async function GroupLinksPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("leads.view")) return <StaffForbidden />
  const { year: requested } = await searchParams
  const year = requested === undefined ? currentAdmissionYear() : /^2\d{3}$/.test(requested) ? Number(requested) : null
  const supabase = await createClient()
  const [links, families] = await Promise.all([
    listGroupLinks(supabase),
    year === null ? null : countInvitedFamilies(supabase, year),
  ])
  const warning = families?.ok ? familiesWarning(families.data) : null
  const saved = links.ok ? links.data.find((link) => link.year === year) : null
  // Delete beside Open to test, for staff who hold Delete records and set group links (#648).
  const found = saved && year !== null && mayDelete(staff.permissions, "group_link") ? await findYearRecordId(supabase, "group_link", year) : null
  const linkId = found?.ok ? found.data : null
  return <div className="ag-page">
    <PageHeader title="WhatsApp groups" subtitle="Save the admissions WhatsApp group link for each Enrollment year, even before its Fee schedule is ready." />
    <form action="/staff/group-links" className="ag-field ag-year" aria-label="Choose year">
      <div className="ag-row"><Field id="group-year" name="year" size="compact" placeholder="Year" aria-label="Enrollment year" defaultValue={requested ?? String(year)} required pattern="2\d{3}" inputMode="numeric" /><Button variant="ghost" type="submit">Open year</Button></div>
    </form>
    {year === null ? <p role="alert" className="ag-error">Enter an Enrollment year from 2000 to 2999.</p> : !links.ok ?
      <p role="alert" className="ag-error">The group links could not be loaded. Reload the page to try again.</p> :
      <Card aria-label={`Group ${year}`}>
        <h2 className="kit-card-title">Admissions {year}</h2>
        <div className="ag-card-body ag-narrow">
          {saved ? <div className="ag-cell">
            <p className="ag-p ag-wrap">{saved.url}</p>
            <p className="ag-p ag-quiet">Set by {saved.setByName} on <time dateTime={saved.setAt}>{new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Dar_es_Salaam", dateStyle: "medium", timeStyle: "short" }).format(new Date(saved.setAt))}</time> (Tanzania)</p>
            <div className="ag-row"><a href={saved.url} target="_blank" rel="noopener noreferrer" className="ag-link">Open to test</a>{linkId && <DeleteRecordButton target={{ kind: "group_link", id: linkId, name: String(year) }} after={null} />}</div>
          </div> : <EmptyState title={`No group link saved for ${year} yet.`} />}
          {families && (families.ok ? <div className="ag-stack">
            <p className="ag-p">{familiesInvitedText(families.data)}</p>
            {warning && <Note tone="wait" role="alert">{warning}</Note>}
          </div> : <p role="alert" className="ag-error">The families invited could not be counted. Reload the page to try again.</p>)}
          {staff.permissions.includes("group_links.manage") && <LinkForm key={year} year={year} saved={saved?.url ?? null} />}
        </div>
      </Card>}
    {links.ok && links.data.length > 0 && <nav aria-label="Saved group years" className="ag-row ag-years">{links.data.map((link) => <Link key={link.year} href={`/staff/group-links?year=${link.year}`} className="ag-link">{link.year}</Link>)}</nav>}
  </div>
}
