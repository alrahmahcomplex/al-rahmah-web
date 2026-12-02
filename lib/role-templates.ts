import type { Permission } from "@/lib/permissions"

// The roles the Super Admin creates in one step on Staff and roles (#241).
// A template is only a starting point: the role it makes is ordinary data
// the Super Admin edits afterwards. `manages` names other templates; on
// creation it becomes the role's managed set, the roles whose staff its
// holders may invite, deactivate, reactivate and move between those roles.
// supabase/seeds/00_base.sql recreates the first three locally with these
// permissions; tests/unit/role-templates.test.ts and
// tests/integration/roles-v2.test.ts hold the two together.
export type RoleTemplate = {
  name: string
  // What the role is for, shown beside the template when choosing one.
  summary: string
  permissions: readonly Permission[]
  manages: readonly string[]
}

const ADMISSIONS_STAFF: readonly Permission[] = [
  "follow_ups.record",
  "group_links.manage",
  "interviews.record",
  "leads.close",
  "leads.create",
  "leads.decline",
  "leads.edit",
  "leads.view",
  "payments.view",
  "results.send",
  "school.primary",
  "school.secondary",
  "visits.record",
]

// Reports since the owner's decision of 2026-11-19, so Accountants see the
// Sibling discount follow-up counts (#311).
const ACCOUNTANT: readonly Permission[] = [
  "interview_payments.record",
  "leads.view",
  "payments.record",
  "payments.view",
  "reports.view",
  "school.primary",
  "school.secondary",
]

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    name: "Admissions Staff",
    summary: "Front desk and admissions work on applicants, visits, interviews and follow-ups.",
    permissions: ADMISSIONS_STAFF,
    manages: [],
  },
  {
    name: "Admissions Manager",
    summary: "Runs admissions, approves reopenings, discounts and agents, and manages Admissions Staff.",
    permissions: [
      ...ADMISSIONS_STAFF,
      "academic_years.manage",
      "agents.approve",
      "discount_codes.manage",
      "discounts.approve",
      "leads.export",
      "leads.import",
      "lifecycle.intervene",
      "reopenings.approve",
      "reports.view",
    ],
    manages: ["Admissions Staff"],
  },
  {
    name: "Accountant",
    summary: "Records interview fees and school-fee payments, and sees Reports.",
    permissions: ACCOUNTANT,
    manages: [],
  },
  {
    name: "Head Accountant",
    summary: "An Accountant who also manages the Accountants.",
    permissions: ACCOUNTANT,
    manages: ["Accountant"],
  },
  {
    name: "Administrator",
    summary: "Manages Admissions Managers and Head Accountants. Reads applications, payments and Reports; changes neither.",
    permissions: ["leads.view", "payments.view", "reports.view", "school.primary", "school.secondary"],
    manages: ["Admissions Manager", "Head Accountant"],
  },
]

export function roleTemplate(name: string): RoleTemplate | undefined {
  return ROLE_TEMPLATES.find((template) => template.name === name)
}

// `managed`: another role already manages it. `manages`: the ids of the
// roles it manages now.
type NamedRole = { id: string; name: string; retired: boolean; managed?: boolean; manages?: readonly string[] }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

// The current roles a role made from `template` should manage, and the
// current roles whose own template manages it, matched by name. Creating
// Admissions Staff after the Admissions Manager still puts it in the
// Manager's set, so the order the Super Admin creates roles in doesn't
// matter. A role renamed away from its template's name is not matched, and
// neither is one another role already manages: a role has one managing role
// (#615). Nor is one that already manages the new role's manager, directly
// or through other roles, since management has no cycles.
export function templateLinks(
  template: RoleTemplate,
  roles: readonly NamedRole[],
): { manages: string[]; managedBy: string[] } {
  const current = roles.filter((role) => !role.retired)
  const managedBy = current
    .filter((role) =>
      ROLE_TEMPLATES.some((other) => same(other.name, role.name) && other.manages.includes(template.name)),
    )
    .map((role) => role.id)
  const manages = current
    .filter((role) => !role.managed && template.manages.some((name) => same(name, role.name)))
    .filter((role) => !managedBy.some((manager) => reaches(roles, role.id, manager)))
    .map((role) => role.id)
  return { manages, managedBy }
}

// Whether `from` is `to` or manages it, directly or through other roles.
function reaches(roles: readonly NamedRole[], from: string, to: string): boolean {
  const seen = new Set<string>()
  const next = [from]
  for (let id = next.pop(); id !== undefined; id = next.pop()) {
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    next.push(...(roles.find((role) => role.id === id)?.manages ?? []))
  }
  return false
}
