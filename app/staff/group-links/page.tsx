import type { Metadata } from "next"
import { ButtonLink, Card, CardStack, EmptyState, LinkBox, Note, PageHeader, PageStack, pageTitle, StatusLine, Tabs, YearPicker } from "@/components/kit"
import { currentAdmissionYear, tanzaniaTime } from "@/lib/school-calendar"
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

const yearHref = (year: number) => `/staff/group-links?year=${year}`

export default async function GroupLinksPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("leads.view")) return <StaffForbidden title="WhatsApp groups" thing="the WhatsApp group links" />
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
  return <PageStack>
    <PageHeader title="WhatsApp groups" subtitle="Save the admissions WhatsApp group link for each Enrollment year, even before its Fee schedule is ready." />
    <form action="/staff/group-links" aria-label="Choose year">
      <YearPicker id="group-year" name="year" aria-label="Enrollment year" defaultValue={requested ?? String(year)} required pattern="2\d{3}" />
    </form>
    {links.ok && links.data.length > 0 && <div className="ag-years">
      <Tabs label="Saved group years" scrolls tabs={links.data.map((link) => ({ label: link.year, href: yearHref(link.year) }))} current={year === null ? null : yearHref(year)} />
    </div>}
    {year === null ? <StatusLine>Enter an Enrollment year from 2000 to 2999.</StatusLine> : !links.ok ?
      <StatusLine>The group links could not be loaded. Reload the page to try again.</StatusLine> :
      <Card aria-label={`Group ${year}`}>
        <h2 className="kit-card-title">Admissions {year}</h2>
        <CardStack className="ag-narrow">
          {saved ? <div className="ag-saved">
            <LinkBox label="The group link families get">{saved.url}</LinkBox>
            <p className="ag-p ag-quiet">Set by {saved.setByName} on <time dateTime={saved.setAt}>{tanzaniaTime(saved.setAt)}</time> (Tanzania)</p>
            <div className="ag-row">
              <ButtonLink href={saved.url} target="_blank" rel="noopener noreferrer" variant="ghost" size="small" icon="link">Open to test</ButtonLink>
              {linkId && <DeleteRecordButton target={{ kind: "group_link", id: linkId, name: String(year) }} after={null} />}
            </div>
          </div> : <EmptyState title={`No group link saved for ${year} yet.`} />}
          {families && (families.ok ? <div className="ag-stack">
            <p className="ag-p">{familiesInvitedText(families.data)}</p>
            {warning && <Note tone="wait" role="alert">{warning}</Note>}
          </div> : <StatusLine>The families invited could not be counted. Reload the page to try again.</StatusLine>)}
          {staff.permissions.includes("group_links.manage") && <LinkForm key={year} year={year} saved={saved?.url ?? null} />}
        </CardStack>
      </Card>}
  </PageStack>
}
