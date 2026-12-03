import type { Metadata } from "next"

import { ButtonLink, Card, ListRow, Note, PageHeader, pageTitle } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import { getLeadAccess } from "@/lib/services/lead-access"
import type { School } from "@/lib/services/no-access"
import { createClient } from "@/utils/supabase/server"

import { formatShillings } from "../fees/format"
import StaffNotFound from "../not-found"
import { accessNeeds, opensStudentPage } from "../no-access/needs"
import { NoAccessPage } from "../no-access/no-access-page"
import { requireStaff } from "../session"
import { CustodiansCard, type CustodianCardData } from "./custodians-card"
import { familyTitle, parseFamilyIds } from "./model"
import { readFamily, type FamilyStudent } from "./reads"
import { StudentCard } from "./student-card"
import "../applicants/[id]/lead.css"
import "./family.css"

export const metadata: Metadata = {
  title: pageTitle("Family"),
}

const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? name

// The Family page (#512, prototype v54, owner 2026-11-21): the students one
// Register students or Check-in save made or completed, with their
// custodians and fees, so staff change any answer on one page. The address
// names the students: /staff/family?students=<lead id>,<lead id>, 2 to 8.
// Each is read with the staff member's own session. When none is in a school
// they can see, the page shows No access; one missing makes it not found. Every change goes through the lead
// record's own action, permission and audit.
export default async function FamilyPage({ searchParams }: { searchParams: Promise<{ students?: string | string[] }> }) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) return <FamilyNoAccess needs={accessNeeds(staff)} />

  const ids = parseFamilyIds((await searchParams).students)
  if (!ids) return <StaffNotFound />
  const family = await readFamily(ids, staff.permissions)
  if (family.kind === "not-found") return <MissingFamily ids={ids} viewer={staff} />
  if (family.kind === "unavailable") return UNAVAILABLE

  const { students } = family
  const byId = new Map(students.map((s) => [s.lead.id, s]))
  const mayEdit = staff.permissions.includes("leads.edit")
  const custodians: CustodianCardData[] = family.custodians.flatMap((c) => {
    const members = c.members.map((id) => byId.get(id) as FamilyStudent)
    // readFamily groups only the students that have a custodian.
    const { contact } = members[0].lead
    if (!contact) return []
    return [
      {
        contactId: c.contactId,
        fullName: contact.fullName,
        phone: contact.phone,
        whatsapp: contact.whatsapp,
        members: members.map((m) => ({
          leadId: m.lead.id,
          firstName: firstWord(m.lead.studentName),
          // Null on a current student whose file gave no relationship (#581).
          relationship: m.lead.contact?.relationship ?? null,
          relationshipDescription: m.lead.contact?.relationshipDescription ?? null,
        })),
        children: c.children,
      },
    ]
  })
  const broughtBy = [...new Set(students.flatMap((s) => (s.broughtBy ? [s.broughtBy] : [])))]
  const fees = students.flatMap((s) => (s.fee ? [{ s, fee: s.fee }] : []))
  const total = fees.reduce((sum, { fee }) => sum + (fee.kind === "fee" ? fee.pays : 0), 0)
  const feesComplete = fees.every(({ fee }) => fee.kind === "fee")

  return (
    <div className="fam-page">
      <ButtonLink href="/staff" variant="ghost" size="small" icon="back" className="fam-back">
        Back
      </ButtonLink>
      <PageHeader
        title={familyTitle(students.map((s) => ({ studentName: s.lead.studentName, fatherFullName: s.father, lastNameFrom: s.lastNameFrom })))}
        subtitle={`${students.length} students from one registration, with their custodians. Change any answer here; each change goes to the Activity log.`}
      />
      <div className="fam-cols">
        <div className="fam-stack">
          {students.map((s) => (
            <StudentCard
              key={s.lead.id}
              student={{
                lead: s.lead,
                father: s.father,
                lastNameFrom: s.lastNameFrom,
                previousSchool: s.previousSchool,
                interview: s.interview,
                compareWith: s.compareWith,
              }}
              canEdit={mayEdit && s.open}
            />
          ))}
        </div>
        <div className="fam-stack">
          <CustodiansCard custodians={custodians} broughtBy={broughtBy} />
          {fees.length > 0 && (
            <Card title="School fees this year" className="fam-side">
              <div>
                {fees.map(({ s, fee }) => (
                  <ListRow
                    key={s.lead.id}
                    title={s.lead.studentName}
                    caption={
                      fee.kind === "fee"
                        ? fee.why
                        : fee.kind === "no-schedule"
                          ? `No fee schedule for ${fee.year} yet`
                          : "The fee could not be loaded"
                    }
                    trailing={fee.kind === "fee" ? <b className="kit-num">{formatShillings(fee.pays)}</b> : undefined}
                  />
                ))}
              </div>
              {feesComplete && (
                <div className="fam-tot">
                  <span>Total</span>
                  <b className="kit-num">{formatShillings(total)}</b>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

const UNAVAILABLE = (
  <Note tone="bad" role="alert">
    This family could not be loaded. Try again in a moment.
  </Note>
)

// The Family page for someone who can't see the family (prototype v6): the
// title is just Family, with Back, then No access.
function FamilyNoAccess({ needs }: { needs: Permission[] }) {
  return <NoAccessPage title="Family" back={{ href: "/staff" }} thing="this family" page="family" needs={needs} unavailable={UNAVAILABLE} />
}

// A family the page could not read whole. When every student is in a school
// the viewer can't see, No access asks for those schools; otherwise not found.
async function MissingFamily({ ids, viewer }: { ids: readonly string[]; viewer: { permissions: readonly Permission[] } }) {
  const supabase = await createClient()
  const access = await Promise.all(ids.map((id) => getLeadAccess(supabase, id)))
  const schools = access.flatMap((a): School[] => ("school" in a ? [a.school] : []))
  if (schools.length === ids.length) return <FamilyNoAccess needs={accessNeeds(viewer, { schools: [...new Set(schools)] })} />
  if (access.some((a) => !a.ok && a.error === "unavailable")) return UNAVAILABLE
  return <StaffNotFound />
}
