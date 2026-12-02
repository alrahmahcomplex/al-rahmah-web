import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { Language } from "@/lib/languages"
import { normalizeTanzanianMobile } from "@/lib/phone"

import type { Result } from "./result"
import { gsm7Length, sendSms, type SmsError, type SmsSender } from "./sms"

// The Admission form SMS (owner request 2026-11-28, prototype
// KA76QVeYBjdbNQn6RD63t9, approved 2026-12-02): one SMS to the phone on a sent
// form, in the form's language, with every student's Admission Number, so the
// number stays on the parent's phone for the interview day. One student fits
// one SMS for most names; several go as joined SMS, each student named by
// their first name.
//
// The database keeps it to one SMS per form, stops form SMS once 400 SMS are
// used that day and gives one mobile at most 3 a day (reserve_sms). Only a
// Tanzanian mobile gets one.

export type AdmissionSmsChild = { fullName: string; admissionNumber: string }

// The longest a name runs in the SMS.
const SMS_NAME_LENGTH = 60

// A name as the SMS carries it: letters, spaces, apostrophes and hyphens
// only, accents dropped, at most 60 characters. Anyone can fill in the
// public form, so a "name" never carries digits, links or a long message
// into an SMS sent under the school's name, nor a character that makes the
// SMS cost more.
export function smsName(name: string): string {
  return [...name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[‘’`´]/g, "'").replace(/[‐‑‒–—―]/g, "-")]
    .filter((char) => /[\p{L}\s'-]/u.test(char) && gsm7Length(char) !== null)
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SMS_NAME_LENGTH)
    .trim()
}

// "Assalaam Alaykum MARIAM." or, with no name left, "Assalaam Alaykum."
const greeting = (parent: string) => (parent ? `Assalaam Alaykum ${parent}.` : "Assalaam Alaykum.")

// With several students each goes by their first name, at most 20 letters, so
// eight students with the longest names still fit the 4 joined SMS the
// database allows, with every Admission Number.
const FIRST_NAME_LENGTH = 20

function firstName(fullName: string): string {
  return (smsName(fullName).split(" ")[0] ?? "").slice(0, FIRST_NAME_LENGTH)
}

export function admissionSmsText(language: Language, parentName: string, children: readonly AdmissionSmsChild[]): string {
  const parent = smsName(parentName)
  const [only] = children
  const numbers = children.map((child) => `${firstName(child.fullName)} ${child.admissionNumber}`).join(", ")
  if (language === "en") {
    return children.length === 1
      ? `${greeting(parent)} Al-Rahmah Schools received the application for ${smsName(only.fullName)}. Admission Number: ${only.admissionNumber}. Bring it to school.`
      : `${greeting(parent)} Al-Rahmah Schools received the applications for ${children.length} students. Admission Numbers: ${numbers}. Bring them to school.`
  }
  return children.length === 1
    ? `${greeting(parent)} Al-Rahmah Schools imepokea maombi ya ${smsName(only.fullName)}. Namba ya Udahili: ${only.admissionNumber}. Ihifadhi na uje nayo shuleni.`
    : `${greeting(parent)} Al-Rahmah Schools imepokea maombi ya wanafunzi ${children.length}. Namba za Udahili: ${numbers}. Zihifadhi na uje nazo shuleni.`
}

// The phone the confirmation screen names, written as Tanzanians write it
// ("0712 345 678"), or null when it isn't a Tanzanian mobile, which gets no
// SMS.
export function admissionSmsPhone(phone: string): string | null {
  const mobile = normalizeTanzanianMobile(phone)
  if (!mobile) return null
  const local = `0${mobile.slice(4)}`
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`
}

// Sends the form's SMS. `supabase` holds the secret key. Answers `duplicate`
// when the form already has its SMS (a double tap, a retry).
export async function sendAdmissionSms(
  supabase: SupabaseClient,
  send: SmsSender,
  sms: { submissionKey: string; phone: string; language: Language; parentName: string; children: readonly AdmissionSmsChild[] },
): Promise<Result<{ sendId: string }, SmsError>> {
  if (sms.children.length === 0) return { ok: false, error: { kind: "invalid" } }
  return sendSms(supabase, send, {
    kind: "admission_form",
    to: sms.phone,
    message: admissionSmsText(sms.language, sms.parentName, sms.children),
    submissionKey: sms.submissionKey,
  })
}
