"use server"

import { renderSiblingProof } from "@/lib/activity-messages"
import { tanzaniaToday } from "@/lib/school-calendar"
import {
  readSiblingProofDraft,
  recordFeeAnnouncement,
  recordSiblingProofAsk,
  remindDiscountManager,
  type StepDone,
  type StepRefusal,
} from "@/lib/services/activity-follow-through"
import { asNotFound } from "@/lib/services/no-access"
import { getStaffUser } from "@/lib/services/staff-auth"
import { buildWhatsAppLink, pickWhatsAppNumber } from "@/lib/whatsapp"
import { createClient } from "@/utils/supabase/server"

import { activityScreenPage, type ActivityScreenPage } from "./activity-data"

export type ActivityPageOutcome = { status: "ok"; page: ActivityScreenPage } | { status: "refused"; message: string }

const UNAVAILABLE = "The Activity log could not be loaded. Try again in a moment."
const SIGNED_OUT = "Your session has ended. Sign in again, then try again."
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A page of Home's Activity log for a day, read again as the signed-in staff member. */
export async function loadActivityPage(day: string, page: number): Promise<ActivityPageOutcome> {
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1) return { status: "refused", message: UNAVAILABLE }
  const today = tanzaniaToday()
  if (typeof day !== "string" || !DAY.test(day) || day > today) return { status: "refused", message: "Pick today or an earlier day." }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok) return { status: "refused", message: SIGNED_OUT }
  const read = await activityScreenPage(supabase, { day, page, permissions: staff.data.permissions, today })
  if (read.ok) return { status: "ok", page: read.data }
  return { status: "refused", message: read.error === "invalid_day" ? "Pick today or an earlier day." : UNAVAILABLE }
}

export type StepOutcome = { status: "done"; done: StepDone } | { status: "refused"; message: string }

const STEP_WORDS: Record<StepRefusal, string> = {
  forbidden: "You can’t do this. Ask the Admissions Manager.",
  not_found: "This request is no longer there. Pick the day again to see the log as it is now.",
  decided: "The Manager has already decided this request.",
  wrong_kind: "This step isn’t for this kind of request.",
  already_reminded: "Someone already reminded the Manager about this request today.",
  already_announced: "This student was already announced in the group.",
  not_first: "Only a student’s first payment of the year is announced.",
  current_student: "Returning students are not announced in the group.",
  before_announcing: "This payment was recorded before announcing began.",
  lead_closed: "This application is closed.",
  unavailable: "That didn’t go through. Try again in a moment.",
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function signedIn() {
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  return staff.ok ? supabase : null
}

/** #431: remind the Admissions Manager about a pending discount request. */
export async function remindManager(requestId: string): Promise<StepOutcome> {
  if (typeof requestId !== "string" || !UUID.test(requestId)) return { status: "refused", message: STEP_WORDS.not_found }
  const supabase = await signedIn()
  if (!supabase) return { status: "refused", message: SIGNED_OUT }
  const saved = await remindDiscountManager(supabase, requestId)
  return saved.ok ? { status: "done", done: saved.data } : { status: "refused", message: STEP_WORDS[asNotFound(saved.error, "not_found")] }
}

export type ProofDraft = {
  /** "the father, JUMA SAID". */
  to: string
  /** "07•• ••• 214", never the whole number. */
  maskedPhone: string | null
  whatsapp: { text: string; templateId: string } | null
  sms: { text: string; templateId: string; segments: number }
}

export type ProofDraftOutcome = { status: "ok"; draft: ProofDraft } | { status: "refused"; message: string }

const RELATION = { Mother: "the mother", Father: "the father", Guardian: "the guardian", Other: "the custodian" } as const

/** "07•• ••• 214" for a stored Tanzanian number. */
function masked(phone: string): string | null {
  if (!/^\+255\d{9}$/.test(phone)) return null
  const local = `0${phone.slice(4)}`
  return `${local.slice(0, 2)}•• ••• ${local.slice(-3)}`
}

/** #432: the WhatsApp message and the SMS asking the parents for proof. Records nothing. */
export async function siblingProofDraft(requestId: string): Promise<ProofDraftOutcome> {
  if (typeof requestId !== "string" || !UUID.test(requestId)) return { status: "refused", message: STEP_WORDS.not_found }
  const supabase = await signedIn()
  if (!supabase) return { status: "refused", message: SIGNED_OUT }
  const read = await readSiblingProofDraft(supabase, requestId)
  if (!read.ok) return { status: "refused", message: STEP_WORDS[asNotFound(read.error, "not_found")] }
  const draft = read.data
  const messages = renderSiblingProof(draft)
  const relation = draft.relationship ? RELATION[draft.relationship] : "the family"
  const whatsapp =
    draft.channel === "whatsapp" && messages.whatsapp.fits ? { text: messages.whatsapp.text, templateId: messages.whatsapp.templateId } : null
  return {
    status: "ok",
    draft: {
      to: draft.parentName ? `${relation}, ${draft.parentName.toUpperCase()}` : relation,
      // The number the sheet's first button sends to.
      maskedPhone: masked(whatsapp ? draft.phone : draft.smsPhone),
      whatsapp,
      sms: { text: messages.sms.text, templateId: messages.sms.templateId, segments: messages.sms.segments },
    },
  }
}

export type ProofSendOutcome =
  | { status: "done"; done: StepDone; link: string | null; sms: { text: string; phone: string } | null }
  | { status: "refused"; message: string }

/**
 * #432: record that the parents were asked, as the message leaves the app.
 * WhatsApp hands back the wa.me link to the family's number, built here from
 * the number on file. SMS hands back the text and the whole number, only once
 * the ask is recorded, for staff to send from the office phone, as Result
 * release does.
 */
export async function askForSiblingProof(requestId: string, channel: "whatsapp" | "sms"): Promise<ProofSendOutcome> {
  if (typeof requestId !== "string" || !UUID.test(requestId) || (channel !== "whatsapp" && channel !== "sms")) {
    return { status: "refused", message: STEP_WORDS.not_found }
  }
  const supabase = await signedIn()
  if (!supabase) return { status: "refused", message: SIGNED_OUT }
  const read = await readSiblingProofDraft(supabase, requestId)
  if (!read.ok) return { status: "refused", message: STEP_WORDS[asNotFound(read.error, "not_found")] }
  const messages = renderSiblingProof(read.data)
  let link: string | null = null
  if (channel === "whatsapp") {
    const number = read.data.channel === "whatsapp" ? pickWhatsAppNumber({ phone: read.data.phone }) : null
    const built = number && messages.whatsapp.fits ? buildWhatsAppLink(messages.whatsapp.text, number.digits) : null
    if (!built?.ok) return { status: "refused", message: "This family has no WhatsApp number on file. Copy the SMS instead." }
    link = built.data
  }
  const templateId = channel === "whatsapp" ? messages.whatsapp.templateId : messages.sms.templateId
  const saved = await recordSiblingProofAsk(supabase, requestId, channel, templateId)
  if (!saved.ok) return { status: "refused", message: STEP_WORDS[asNotFound(saved.error, "not_found")] }
  const direct = read.data.smsPhone
  const phone = /^\+255\d{9}$/.test(direct) ? `0${direct.slice(4)}` : direct
  return { status: "done", done: saved.data, link, sms: channel === "sms" ? { text: messages.sms.text, phone } : null }
}

/** #433: record that a first school-fee payment was announced in the parents' group. */
export async function announceFee(paymentId: string, channel: "whatsapp" | "copy", templateId: string): Promise<StepOutcome> {
  if (typeof paymentId !== "string" || !UUID.test(paymentId) || (channel !== "whatsapp" && channel !== "copy") || typeof templateId !== "string") {
    return { status: "refused", message: STEP_WORDS.not_found }
  }
  const supabase = await signedIn()
  if (!supabase) return { status: "refused", message: SIGNED_OUT }
  const saved = await recordFeeAnnouncement(supabase, paymentId, channel, templateId)
  return saved.ok ? { status: "done", done: saved.data } : { status: "refused", message: STEP_WORDS[asNotFound(saved.error, "not_found")] }
}
