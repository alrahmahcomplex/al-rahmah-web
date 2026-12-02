// The fixed permission list from CONTEXT.md. The database holds the same
// names in `public.permissions`; tests/integration/staff-rbac.test.ts fails if the two
// drift apart.
export const PERMISSIONS = [
  "leads.view",
  "leads.create",
  "leads.edit",
  "visits.record",
  "interviews.record",
  "interview_payments.record",
  "results.send",
  "follow_ups.record",
  "leads.decline",
  "leads.close",
  "reopenings.approve",
  "lifecycle.intervene",
  "agents.approve",
  "payments.view",
  "payments.record",
  "discounts.approve",
  "academic_years.manage",
  "group_links.manage",
  // The full audit history. No role can hold it: only the Super Admin, who
  // answers true for every permission, has it (#237).
  "audit.view",
  // The Reports page (#241), once shown to holders of the retired
  // staff.administer.
  "reports.view",
  // The standard interview discount, each agent's own amount and Promo
  // codes: one permission for all three (owner decision of 2026-11-09).
  "discount_codes.manage",
  // The student import and export. The export's contact columns need
  // leads.export; its full columns only the Super Admin, never a permission.
  "leads.import",
  "leads.export",
  // Marking the agreement of a Conditional interview result signed: the
  // heads of school hold the agreements (owner decision of 2026-11-27).
  "agreements.mark",
  // Importing the school's current students, and removing or moving one
  // (#581): the heads of school. The Super Admin ticks it on their roles.
  "current_students.manage",
  // Assigning an applicant to one of the staff the holder's role manages
  // (prototype D7FoCbSoow7QWMMDAf1MVf v5, owner answers of 2026-12-01).
  "leads.assign",
  // Which school's students the role sees (school split, #614 and ADR 0011):
  // primary is DAY CARE to STD 7, secondary FORM 1 to FORM 4.
  "school.primary",
  "school.secondary",
] as const

// Never offered on a role, so the Roles tab leaves it out.
export const RESERVED_PERMISSIONS: readonly Permission[] = ["audit.view"]

export type Permission = (typeof PERMISSIONS)[number]

// Not on the Roles page yet. Until part 7 of the school split (#622), every
// role that views applicants or payments holds both schools
// (supabase/migrations/20270227100100_school_split_foundation.sql), and a
// save sends only the boxes it changed, so the hidden ones stay as they are.
export const NOT_YET_SHOWN_PERMISSIONS: readonly Permission[] = ["school.primary", "school.secondary"]

// A permission that is useless without another (#244): every Reports count is
// answered only under leads.view, and so is every discount and export
// screen; the import creates leads. The database keeps each pair together
// (supabase/migrations/20261204130100_discount_import_export_permissions.sql);
// the role screen uses this to select and clear them together and name the
// one needed. Check-in needs school-fee payments (#460,
// supabase/migrations/20270103100100_check_in_implies_payments_view.sql).
// A current student is a record, so managing them needs leads.view (#581,
// supabase/migrations/20270212100100_current_students.sql).
// No needed permission needs another, so one step is always enough.
export const PERMISSION_NEEDS: Readonly<Partial<Record<Permission, Permission>>> = {
  "reports.view": "leads.view",
  "discount_codes.manage": "leads.view",
  "leads.import": "leads.create",
  "leads.export": "leads.view",
  "visits.record": "payments.view",
  "current_students.manage": "leads.view",
  "leads.assign": "leads.view",
}

// The other permissions that change when `permission` is selected or
// cleared on a role holding `held`: selecting adds what it needs, clearing
// takes away what needs it. Matches the database trigger.
export function impliedChanges(held: readonly string[], permission: Permission, granted: boolean): Permission[] {
  if (granted) {
    const needed = PERMISSION_NEEDS[permission]
    return needed && !held.includes(needed) ? [needed] : []
  }
  return (Object.entries(PERMISSION_NEEDS) as [Permission, Permission][])
    .filter(([dependent, needed]) => needed === permission && held.includes(dependent))
    .map(([dependent]) => dependent)
}
