import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import {
  getLead,
  isClosed,
  updateGuardianContact,
  updateLeadDetails,
  type ContactChanges,
  type CorrectionError,
  type Lead,
  type LeadDetailsChanges,
} from "./leads"
import { fatherNameCorrectionError, type FatherNameCorrectionError } from "./lead-details"
import {
  applyReApplicationParent,
  getReApplication,
  type ReApplicationField,
  type SubmittedDetails,
} from "./re-applications"
import { setLeadReferralCode } from "./referral"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// Apply on a Re-application (#78): writes one value the family sent to the
// lead or its parent/guardian contact, through the lead module's ordinary
// corrections. So it needs leads.edit, is audited as the staff member's edit,
// and is refused on a closed lead like any other correction. The Discount code
// (#84) goes through the lead's Referral code rules instead, which take only
// a code a registered agent holds. The father's full name (#421) goes through
// the lead's father's-name save instead, with its sibling questions:
// reApplicationFather reads what that save needs.

export type ApplyError =
  | CorrectionError
  | { kind: "not-differing" }
  // No agent holds the Discount code the family sent.
  | { kind: "unknown-code" }
  // Only a retired agent record holds it.
  | { kind: "retired-code" }

// The fields Apply writes here; the father's full name has its own save.
export type AppliedField = Exclude<ReApplicationField, "father_full_name">

// The fields Apply writes as a lead or contact correction.
export type CorrectedField = Exclude<AppliedField, "discount_code">

export type SubmittedChange = { to: "lead"; changes: LeadDetailsChanges } | { to: "contact"; changes: ContactChanges }

// What Apply writes for one field: that field alone, except that the
// relationship and its details always travel together.
export function submittedChange(field: CorrectedField, sent: SubmittedDetails): SubmittedChange {
  switch (field) {
    case "student_name":
      return { to: "lead", changes: { fullName: sent.studentName } }
    case "class_name":
      return { to: "lead", changes: { className: sent.className } }
    case "enrollment_year":
      return { to: "lead", changes: { enrollmentYear: sent.enrollmentYear } }
    case "day_or_boarding":
      return { to: "lead", changes: { dayOrBoarding: sent.dayOrBoarding } }
    case "contact_name":
      return { to: "contact", changes: { fullName: sent.contactName } }
    case "relationship":
    case "relationship_description":
      return {
        to: "contact",
        changes: { relationship: sent.relationship, relationshipDescription: sent.relationshipDescription },
      }
    case "phone":
      return { to: "contact", changes: { phone: sent.phone } }
    case "whatsapp":
      return { to: "contact", changes: { whatsapp: sent.whatsapp } }
  }
}

// Applies one field that differed when the re-application arrived. The value
// is read from the re-application, never taken from the caller. A contact
// change reaches every child on the contact; with `expectedChildren`, the ids
// of the leads the staff member was told it reaches, it is refused as
// `children-changed` if they differ by then.
export async function applyReApplicationField(
  supabase: SupabaseClient,
  reApplicationId: string,
  field: AppliedField,
  expectedChildren?: string[],
): Promise<Result<null, ApplyError> | NoAccess> {
  const found = await applicable(supabase, reApplicationId, field)
  if (!found.ok) return found
  const { lead, sent } = found.data
  if (field === "discount_code") return applyDiscountCode(supabase, lead.id, sent.discountCode)

  // A current student with no parent on file, matched by name (#590): the
  // parent's fields add the parent the form sent; the student's fields are
  // ordinary corrections.
  const contact = lead.contact
  const change = submittedChange(field, sent)
  if (!contact) {
    if (change.to === "lead") return withoutAnswer(await updateLeadDetails(supabase, lead.id, change.changes))
    return applyParent(supabase, reApplicationId)
  }

  // A separate WhatsApp number equal to the current phone is normalized to
  // null by the contact correction. Apply Phone first so this value can stay.
  if (field === "whatsapp" && sent.whatsapp === contact.phone && sent.phone !== contact.phone) {
    return { ok: false, error: { kind: "phone-first" } }
  }

  if (change.to === "lead") return withoutAnswer(await updateLeadDetails(supabase, lead.id, change.changes))
  return updateGuardianContact(supabase, contact.id, change.changes, expectedChildren, lead.id)
}

// A field Apply may write: one that differed when the re-application arrived,
// on a form staff did not mark as another child's, for a lead still open.
async function applicable(
  supabase: SupabaseClient,
  reApplicationId: string,
  field: ReApplicationField,
): Promise<Result<{ lead: Lead; sent: SubmittedDetails }, ApplyError>> {
  const reApplication = await getReApplication(supabase, reApplicationId)
  if (!reApplication.ok) return { ok: false, error: { kind: reApplication.error } }
  if (!reApplication.data.differingFields.includes(field)) return { ok: false, error: { kind: "not-differing" } }
  // Staff said the form was another child's (#590): nothing of it is applied.
  if (reApplication.data.notThisChild) return { ok: false, error: { kind: "not-found" } }

  const lead = await getLead(supabase, reApplication.data.leadId)
  if (!lead.ok) return { ok: false, error: { kind: lead.error } }
  // Refuse early for a closed lead. Every save checks again in the database
  // while holding the re-application's lead through the write.
  if (isClosed(lead.data)) return { ok: false, error: { kind: "closed" } }
  return { ok: true, data: { lead: lead.data, sent: reApplication.data.submitted } }
}

// What Apply on the Father's full name row saves (#421): the name the family
// sent, read from the re-application, never taken from the caller, and the
// lead it goes on. Refused like any Apply when it did not differ on arrival,
// the form was another child's or the lead is closed.
export async function reApplicationFather(
  supabase: SupabaseClient,
  reApplicationId: string,
): Promise<Result<{ leadId: string; fatherFullName: string }, ApplyError>> {
  const found = await applicable(supabase, reApplicationId, "father_full_name")
  if (!found.ok) return found
  const { lead, sent } = found.data
  if (sent.fatherFullName === null) return { ok: false, error: { kind: "not-differing" } }
  return { ok: true, data: { leadId: lead.id, fatherFullName: sent.fatherFullName } }
}

// Saves the father's full name a re-application sent onto its lead (#421),
// with the "One name, or two?" answer when there is one. The database reads
// the name from the re-application and holds it while it saves, so a form
// marked Not this child meanwhile is refused (`not-found`), never applied.
export async function applyReApplicationFatherName(
  supabase: SupabaseClient,
  reApplicationId: string,
  change: { answer?: "typo" | "different"; spelling?: string },
): Promise<Result<null, FatherNameCorrectionError> | NoAccess> {
  const { error } = await supabase.rpc("apply_re_application_father", {
    re_application_id: reApplicationId,
    father_name_answer: change.answer ?? null,
    father_name_spelling: change.spelling ?? null,
  })
  const denied = noAccess(error)
  if (denied) return denied
  if (!error) return { ok: true, data: null }
  // Not this child since, or a name that did not differ: the page offers no
  // Apply for either, so both read as a re-application to reload.
  if (error.message === "not_this_child" || error.message === "not_differing") return { ok: false, error: { kind: "not-found" } }
  return { ok: false, error: fatherNameCorrectionError(error, "apply a re-application's father's full name") }
}

// The parent the form sent, onto a student with none (#590).
async function applyParent(supabase: SupabaseClient, reApplicationId: string): Promise<Result<null, ApplyError> | NoAccess> {
  const added = await applyReApplicationParent(supabase, reApplicationId)
  if (added.ok) return { ok: true, data: null }
  switch (added.error) {
    case "forbidden":
    case "not-found":
    case "closed":
    case "unavailable":
      return { ok: false, error: { kind: added.error } }
    // A parent was added since the page opened.
    case "has-parent":
      return { ok: false, error: { kind: "children-changed" } }
    // Not this child was used since the page opened.
    case "not-this-child":
      return { ok: false, error: { kind: "not-found" } }
    case "no_access":
      return added
  }
}

// The family's Discount code, as the lead's Referral code, through
// setLeadReferralCode: leads.edit, an open lead and a registered agent's code,
// all checked again in the database. A lead that already holds it has
// nothing left to apply, which is what Apply asked for.
async function applyDiscountCode(
  supabase: SupabaseClient,
  leadId: string,
  code: string | null,
): Promise<Result<null, ApplyError> | NoAccess> {
  if (code === null) return { ok: false, error: { kind: "not-differing" } }
  const set = await setLeadReferralCode(supabase, leadId, code)
  if (set.ok) return { ok: true, data: null }
  switch (set.error) {
    case "no-change":
      return { ok: true, data: null }
    case "lead-closed":
      return { ok: false, error: { kind: "closed" } }
    case "forbidden":
    case "not-found":
    case "unknown-code":
    case "retired-code":
    case "unavailable":
      return { ok: false, error: { kind: set.error } }
    case "no_access":
      return set
  }
}

// Apply says only whether the change was saved.
function withoutAnswer<T, E>(result: Result<T, E> | NoAccess): Result<null, E> | NoAccess {
  return result.ok ? { ok: true, data: null } : result
}
