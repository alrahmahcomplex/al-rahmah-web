import type { SupabaseClient } from "@supabase/supabase-js"

import type { LeadClass, Relationship } from "./leads"
import type { Result } from "./result"
import { noAccess, type NoAccess } from "./no-access"

// The steps the Activity log takes on a row (prototype HVYEGfBB17CBXUgsa3Byps
// v2): remind the Admissions Manager about a discount request (#431), ask the
// parents for proof of a Sibling request (#432), and announce a first
// school-fee payment in the parents' group (#433). Each is one database
// function that checks the permission and records the step.

export type StepRefusal =
  | "forbidden"
  | "not_found"
  | "decided"
  | "wrong_kind"
  | "already_reminded"
  | "already_announced"
  | "not_first"
  | "current_student"
  | "before_announcing"
  | "lead_closed"
  | "unavailable"

const REFUSALS = new Set<StepRefusal>([
  "forbidden",
  "not_found",
  "decided",
  "wrong_kind",
  "already_reminded",
  "already_announced",
  "not_first",
  "current_student",
  "before_announcing",
  "lead_closed",
])

function refusal(error: { message: string; code?: string }, what: string): StepRefusal {
  if (REFUSALS.has(error.message as StepRefusal)) return error.message as StepRefusal
  if (error.code === "42501") return "forbidden"
  console.error(`Could not ${what}`, error)
  return "unavailable"
}

export type StepDone = { by: string; at: string }

/** #431: remind the Manager about a pending Staff child or Qualified orphan request, once a day. */
export async function remindDiscountManager(supabase: SupabaseClient, requestId: string): Promise<Result<StepDone, StepRefusal> | NoAccess> {
  const { data, error } = await supabase.rpc("remind_discount_manager", { request_id: requestId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: refusal(error, "remind the manager") }
  const saved = data as { reminded_by: string; reminded_at: string }
  return { ok: true, data: { by: saved.reminded_by, at: saved.reminded_at } }
}

export type SiblingProofDraft = {
  leadId: string
  studentName: string
  className: LeadClass
  admissionNumber: string
  siblingName: string | null
  parentName: string
  relationship: Relationship | null
  /** WhatsApp when the family has a Tanzanian mobile on file, as for results. */
  channel: "whatsapp" | "sms"
  /** The number the message goes to. Server-side only: the screen gets it masked. */
  phone: string
  /** The direct phone, where an SMS goes. Server-side only. */
  smsPhone: string
}

/** #432: what the proof message needs for a pending Sibling request. Records nothing. */
export async function readSiblingProofDraft(supabase: SupabaseClient, requestId: string): Promise<Result<SiblingProofDraft, StepRefusal> | NoAccess> {
  const { data, error } = await supabase.rpc("sibling_proof_draft", { request_id: requestId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: refusal(error, "read the proof message") }
  const row = data as Record<string, unknown>
  return {
    ok: true,
    data: {
      leadId: row.lead_id as string,
      studentName: row.student_name as string,
      className: row.class_name as LeadClass,
      admissionNumber: row.admission_number as string,
      siblingName: (row.sibling_name as string | null) ?? null,
      parentName: (row.parent_name as string | null) ?? "",
      relationship: (row.relationship as Relationship | null) ?? null,
      channel: row.channel === "whatsapp" ? "whatsapp" : "sms",
      phone: (row.phone as string | null) ?? "",
      smsPhone: (row.sms_phone as string | null) ?? "",
    },
  }
}

/** #432: record that the parents were asked, when the message leaves the app. */
export async function recordSiblingProofAsk(
  supabase: SupabaseClient,
  requestId: string,
  channel: "whatsapp" | "sms",
  templateId: string,
): Promise<Result<StepDone, StepRefusal> | NoAccess> {
  const { data, error } = await supabase.rpc("record_sibling_proof_ask", { request_id: requestId, channel, template_id: templateId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: refusal(error, "record the proof request") }
  const saved = data as { asked_by: string; asked_at: string }
  return { ok: true, data: { by: saved.asked_by, at: saved.asked_at } }
}

/** #433: record that a first school-fee payment was announced in the parents' group. */
export async function recordFeeAnnouncement(
  supabase: SupabaseClient,
  paymentId: string,
  channel: "whatsapp" | "copy",
  templateId: string,
): Promise<Result<StepDone, StepRefusal> | NoAccess> {
  const { data, error } = await supabase.rpc("record_fee_announcement", { payment_id: paymentId, channel, template_id: templateId })
  const denied = noAccess(error)
  if (denied) return denied
  if (error) return { ok: false, error: refusal(error, "record the announcement") }
  const saved = data as { announced_by: string; announced_at: string }
  return { ok: true, data: { by: saved.announced_by, at: saved.announced_at } }
}
