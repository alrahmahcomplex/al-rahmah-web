import { formatDate } from "@/lib/school-calendar"
import type { Lead } from "@/lib/services/leads"

// The lead's student and parent or guardian as read-only rows, for the lead
// page's Overview cards and the reopening hand-off.

export function studentRows(lead: Lead): [string, string][] {
  return [
    ["Class", lead.className],
    ["Enrollment year", String(lead.enrollmentYear)],
    ["Day or boarding", lead.dayOrBoarding],
    ["Status", lead.status],
    ["Visit date", lead.visitDate ? formatDate(lead.visitDate) : "Not visited yet"],
  ]
}

// A current student may have no parent on file, or a parent with no
// relationship (#581): the rows that have nothing to say are left out.
export function parentRows(lead: Lead): [string, string][] {
  const { contact } = lead
  if (!contact) return []
  const relationship =
    contact.relationship === "Other" && contact.relationshipDescription ? `Other: ${contact.relationshipDescription}` : contact.relationship
  return [
    ["Full name", contact.fullName],
    ...(relationship ? ([["Relationship", relationship]] as [string, string][]) : []),
    ["Phone", contact.phone],
    ["WhatsApp", contact.whatsapp ?? "Same as phone"],
  ]
}
