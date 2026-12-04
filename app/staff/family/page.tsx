import type { Metadata } from "next"

import { Card, ListRow, Note, OtherSchoolCard, PageHeader, pageTitle } from "@/components/kit"
import type { Permission } from "@/lib/permissions"

import { mayDelete } from "../_delete-records/words"
import { formatShillings } from "../fees/format"
import StaffNotFound from "../not-found"
import { accessNeeds, opensStudentPage, schoolsSeen } from "../no-access/needs"
import { NoAccessPage } from "../no-access/no-access-page"
import { requireStaff } from "../session"
import { CustodiansCard, type CustodianCardData } from "./custodians-card"
import { custodianFamilyHref, familyTitle, feesTitle, parseFamilyIds, parseFamilyStudent } from "./model"
import { readCustodianFamily, readFamily, type Family, type FamilyStudent } from "./reads"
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
// Each is read with the staff member's own session. A student in a school
// they can't see shows by name and class only, below their own (prototype
// v6); when they see none, the page shows No access. One missing makes it
// not found. Every change goes through the lead
// record's own action, permission and audit.
//
// Opened from a student's record (#514, prototype v2), the address is
// /staff/family?student=<lead id>: every child on that student's custodian,
// oldest first, with no cap (readCustodianFamily). Each card then shows its
// year after the Admission Number.
export default async function FamilyPage({ searchParams }: { searchParams: Promise<{ students?: string | string[]; student?: string | string[] }> }) {
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) return <FamilyNoAccess needs={accessNeeds(staff)} />

  const params = await searchParams
  const fromRecord = params.student !== undefined
  const anchor = fromRecord ? parseFamilyStudent(params.student) : null
  let ids: string[]
  let family: Family
  if (fromRecord) {
    if (!anchor) return <StaffNotFound />
    ;({ family, ids } = await readCustodianFamily(anchor, staff.permissions))
  } else {
    const named = parseFamilyIds(params.students)
    if (!named) return <StaffNotFound />
    ids = named
    family = await readFamily(named, staff.permissions)
  }
  if (family.kind === "not-found") return <StaffNotFound />
  if (family.kind === "hidden") return <FamilyNoAccess needs={accessNeeds(staff, { schools: family.schools })} />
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
  // Fees of different years (an older child, from a record) say their year, and add up to no total.
  const manyYears = new Set(fees.map(({ s }) => s.lead.enrollmentYear)).size > 1
  // A total would leave out the fees of students in a school the viewer can't see, so none shows then.
  const feesComplete = fees.every(({ fee }) => fee.kind === "fee") && family.allSeen && !manyYears
  const sees = schoolsSeen(staff)
  const canDelete = mayDelete(staff.permissions, "student")
  // After a delete: the family again with those left, or the one student's
  // own page (the Family page needs 2 or more), while the viewer can see one
  // of them; otherwise Applicants. From a record, the family is read again
  // from the same student, or from the oldest left when that one was deleted.
  const seen = new Set(students.map((s) => s.lead.id))
  const afterDeleting = (leadId: string) => {
    const left = ids.filter((id) => id !== leadId)
    if (anchor) {
      const seenLeft = left.filter((id) => seen.has(id))
      if (seenLeft.length === 0) return "/staff/applicants"
      if (seenLeft.length === 1) return `/staff/applicants/${seenLeft[0]}`
      return custodianFamilyHref(seenLeft.includes(anchor) ? anchor : seenLeft[0])
    }
    if (left.length >= 2 && left.some((id) => seen.has(id))) return `/staff/family?students=${left.join(",")}`
    if (left.length === 1 && seen.has(left[0])) return `/staff/applicants/${left[0]}`
    return "/staff/applicants"
  }

  return (
    <div className="fam-page">
      <PageHeader
        title={familyTitle(students.map((s) => ({ studentName: s.lead.studentName, fatherFullName: s.father, lastNameFrom: s.lastNameFrom })))}
        back={{ fallback: "/staff", within: "/staff" }}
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
              showYear={fromRecord}
              sees={sees}
              deleteAfter={canDelete ? afterDeleting(s.lead.id) : null}
            />
          ))}
          {family.hidden.map((child) => (
            <OtherSchoolCard key={child.leadId} name={child.studentName} studentClass={child.className} school={child.school} />
          ))}
        </div>
        <div className="fam-stack">
          <CustodiansCard custodians={custodians} broughtBy={broughtBy} />
          {fees.length > 0 && (
            <Card title={feesTitle(fees.map(({ s }) => s.lead.enrollmentYear), fromRecord)} className="fam-side">
              <div>
                {fees.map(({ s, fee }) => (
                  <ListRow
                    key={s.lead.id}
                    title={s.lead.studentName}
                    caption={
                      fee.kind === "fee"
                        ? manyYears
                          ? `${s.lead.enrollmentYear} · ${fee.why}`
                          : fee.why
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
  return <NoAccessPage title="Family" back={{ fallback: "/staff", within: "/staff" }} thing="this family" page="family" needs={needs} unavailable={UNAVAILABLE} />
}

