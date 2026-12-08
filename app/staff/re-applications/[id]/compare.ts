import { spacedPhone } from "@/lib/format"
import { sameFatherName } from "@/lib/names"
import type { Lead } from "@/lib/services/leads"
import type { ReApplicationField, SubmittedDetails } from "@/lib/services/re-applications"

import { FIELD_LABELS } from "../format"

// One field of a re-application beside the lead's value now.
export type ComparedField = {
  field: ReApplicationField
  label: string
  stored: string
  sent: string
  // The number as the family typed it, when that reads differently.
  typedAs: string | null
  // Differed from the lead when the re-application arrived: the fields the
  // queue counts, highlighted here.
  differed: boolean
  // The lead holds what the family sent, now: applied, or corrected since.
  matchesNow: boolean
  // The lead holds no value at all, shown as Not recorded yet (the father's
  // full name of an old lead with a two-word name).
  storedMissing: boolean
  // Said under the sent value: why the family sent none.
  sentNote: string | null
  // The family sent nothing to compare: no Discount code, or no father's
  // name on a form from before the question.
  nothingSent: boolean
}

const FIELDS: ReApplicationField[] = [
  "student_name",
  "father_full_name",
  "class_name",
  "enrollment_year",
  "day_or_boarding",
  "contact_name",
  "relationship",
  "relationship_description",
  "phone",
  "whatsapp",
  "discount_code",
]

const whatsappText = (whatsapp: string | null) => (whatsapp ? spacedPhone(whatsapp) : "Same as phone")

// The lead's value and the family's, raw and as shown, for one field.
// `referralCode` is the lead's Referral code, which the Discount code is
// compared with; `leadFather` is the lead's father's full name.
function values(field: ReApplicationField, lead: Lead, sent: SubmittedDetails, referralCode: string | null, leadFather: string | null) {
  // A Re-application is matched by the parent's number, so its lead has a
  // parent; only a current student's parent may lack a relationship (#581).
  const contact = lead.contact
  switch (field) {
    case "student_name":
      return { stored: lead.studentName, sent: sent.studentName }
    case "father_full_name":
      // A form sent before it asked for the father's three names sent none,
      // which never differs and offers nothing to apply.
      return {
        stored: leadFather ?? "",
        sent: sent.fatherFullName ?? "Not sent",
        same: sameFatherName(sent.fatherFullName, leadFather),
        storedMissing: leadFather === null,
        sentNote: sent.fatherFullName === null ? "Sent before the form asked for the father’s three names." : null,
        nothingSent: sent.fatherFullName === null,
      }
    case "class_name":
      return { stored: lead.className, sent: sent.className }
    case "enrollment_year":
      return { stored: String(lead.enrollmentYear), sent: String(sent.enrollmentYear) }
    case "day_or_boarding":
      return { stored: lead.dayOrBoarding, sent: sent.dayOrBoarding }
    case "contact_name":
      return { stored: contact?.fullName ?? "None", sent: sent.contactName }
    case "relationship":
      return { stored: contact?.relationship ?? "None", sent: sent.relationship }
    case "relationship_description":
      return {
        stored: contact?.relationshipDescription ?? "None",
        sent: sent.relationshipDescription ?? "None",
        same: (contact?.relationshipDescription ?? null) === sent.relationshipDescription,
      }
    case "phone":
      return { stored: contact ? spacedPhone(contact.phone) : "None", sent: spacedPhone(sent.phone), same: contact?.phone === sent.phone }
    case "whatsapp":
      return {
        stored: whatsappText(contact?.whatsapp ?? null),
        sent: whatsappText(sent.whatsapp),
        same: contact !== null && contact.whatsapp === sent.whatsapp,
        typedAs: sent.whatsappAsSent && sent.whatsappAsSent !== whatsappText(sent.whatsapp) ? sent.whatsappAsSent : null,
      }
    case "discount_code":
      // No code sent never matches: there is no code to apply.
      return {
        stored: referralCode ?? "None",
        sent: sent.discountCode ?? "None",
        same: sent.discountCode !== null && sent.discountCode === referralCode,
        nothingSent: sent.discountCode === null,
      }
  }
}

// Every field the Admission form sends, the lead's value beside the family's,
// the Discount code beside the lead's Referral code (`referralCode`), and the
// father's full name beside the lead's (`leadFather`). The highlight follows
// what differed on arrival, as the queue counts it.
export function compareFields(
  lead: Lead,
  sent: SubmittedDetails,
  differing: ReApplicationField[],
  referralCode: string | null,
  leadFather: string | null,
): ComparedField[] {
  const differed = new Set(differing)
  return FIELDS.map((field) => {
    const shown = values(field, lead, sent, referralCode, leadFather)
    const phoneTyped = field === "phone" && sent.phoneAsSent !== shown.sent ? sent.phoneAsSent : null
    return {
      field,
      label: FIELD_LABELS[field],
      stored: shown.stored,
      sent: shown.sent,
      typedAs: "typedAs" in shown ? (shown.typedAs ?? null) : phoneTyped,
      differed: differed.has(field),
      matchesNow: "same" in shown ? Boolean(shown.same) : shown.stored === shown.sent,
      storedMissing: "storedMissing" in shown ? Boolean(shown.storedMissing) : false,
      sentNote: "sentNote" in shown ? (shown.sentNote ?? null) : null,
      nothingSent: "nothingSent" in shown ? Boolean(shown.nothingSent) : false,
    }
  })
}

// Whether a field folds away under "N more fields match" (prototype
// XscvDpZzbCKhQWiPZ8W8oD v2): it did not differ when the form arrived, and it
// still matches, or the family sent nothing to compare, or the two sides
// still read the same (a WhatsApp with no parent on file). A field the lead
// changed since the form arrived stays in view.
export function foldsAway(row: ComparedField): boolean {
  if (row.differed) return false
  if (row.matchesNow || row.nothingSent) return true
  return row.stored === row.sent
}

// Request reopening from a re-application. The link names the lead and the
// re-application, never what the family sent.
export function reopeningHref(leadId: string, reApplicationId: string): string {
  const query = new URLSearchParams({ source: "re_application", re_application: reApplicationId })
  return `/staff/applicants/${encodeURIComponent(leadId)}/reopen?${query}`
}
