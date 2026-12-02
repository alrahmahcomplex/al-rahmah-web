"use server"

import { headers } from "next/headers"
import { after } from "next/server"

import { admissionContact, admissionYears, parseAdmissionForm, type AdmissionForm } from "@/lib/admission-form"
import { getLanguage } from "@/lib/language"
import { checkPublicFormLimit } from "@/lib/rate-limit"
import { normalizeDiscountCode } from "@/lib/referral-link"
import { submitAdmissionForm as saveAdmissionForm, type ChildOutcome } from "@/lib/services/admission-form"
import { admissionSmsPhone, sendAdmissionSms } from "@/lib/services/admission-sms"
import { estimateFormDiscountCode } from "@/lib/services/referral"
import { smsSender } from "@/lib/services/sms"
import { tanzaniaToday } from "@/lib/school-calendar"
import { verifyTurnstile } from "@/lib/turnstile"
import { publicFormClient } from "@/utils/supabase/public-form"

import { defaultYear } from "./flow"
import type { AdmissionCalendar, AdmissionFormState, DiscountCodeCheck } from "./outcome"

// The server's years, sent with a refused year.
function calendarFor(field: string): { calendar?: AdmissionCalendar } {
  if (field !== "enrollment_year") return {}
  const years = admissionYears()
  return { calendar: { years, defaultYear: defaultYear(years, tanzaniaToday()) } }
}

// Sends the public Admission form. In this order, so nothing is written
// unless both checks pass: the rate limit, Turnstile, the form's own checks,
// then the admission-form service.
export async function submitAdmissionForm(
  _previous: AdmissionFormState,
  formData: FormData,
): Promise<AdmissionFormState> {
  const requestHeaders = await headers()

  // Counted per family as well as per IP, so families on one shared
  // connection don't use up each other's tries.
  const subject = admissionContact(formData.get("form"))
  if ((await checkPublicFormLimit({ headers: requestHeaders, key: "admission", subject })) === "limited") {
    return { status: "rate-limited" }
  }

  const check = await verifyTurnstile({
    token: formData.get("cf-turnstile-response"),
    action: "admission",
    remoteIp: requestHeaders.get("x-real-ip"),
    hostname: requestHeaders.get("host"),
  })
  if (!check.ok) return { status: "check-failed" }

  const parsed = parseAdmissionForm(formData.get("form"), admissionYears())
  if (!parsed.ok) return { status: "invalid", ...parsed.error, ...calendarFor(parsed.error.field) }

  let supabase
  try {
    supabase = publicFormClient()
  } catch (error) {
    console.error("Admission form: Supabase is not configured", error)
    return { status: "unavailable" }
  }
  if (!supabase) return { status: "unavailable" }

  let saved
  try {
    saved = await saveAdmissionForm(supabase, parsed.data)
  } catch (error) {
    console.error("Admission form: saving failed", error)
    return { status: "unavailable" }
  }
  if (saved.ok) {
    const smsTo = await textAdmissionNumbers(supabase, parsed.data, saved.data)
    return { status: "confirmed", children: saved.data, ...(smsTo ? { smsTo } : {}) }
  }
  switch (saved.error.kind) {
    case "invalid":
      return {
        status: "invalid",
        field: saved.error.field,
        child: saved.error.child,
        ...(saved.error.part ? { part: saved.error.part } : {}),
        ...calendarFor(saved.error.field),
      }
    case "already-sent":
      return { status: "already-sent", children: saved.error.children, complete: saved.error.complete }
    case "unavailable":
      return { status: "unavailable" }
  }
}

// Texts the Admission Numbers to the phone on the form once the answer has
// gone, so the page never waits for Beem. Answers the phone as the screen
// names it, or null when it isn't a Tanzanian mobile, which gets no SMS. A
// second send of the same form (a double tap) asks again; the database sends
// one SMS per form.
async function textAdmissionNumbers(
  supabase: NonNullable<ReturnType<typeof publicFormClient>>,
  form: AdmissionForm,
  children: ChildOutcome[],
): Promise<string | null> {
  const shown = admissionSmsPhone(form.parent.phone)
  if (!shown) return null
  const language = await getLanguage()
  after(async () => {
    const sent = await sendAdmissionSms(supabase, smsSender(), {
      submissionKey: form.submissionKey,
      phone: form.parent.phone,
      language,
      parentName: form.parent.fullName,
      children,
    })
    if (!sent.ok && sent.error.kind !== "duplicate") console.error("Admission form: the SMS didn't go", sent.error)
  })
  return shown
}

// Checks a Discount code typed on the review step, for the note under the
// field and the fee. It writes nothing, so it runs without Turnstile, but
// under the rate limit, so nobody can list every code cheaply. A value that
// isn't a code is looked up as no code at all, so it comes back `unknown`
// with the standard fee.
export async function checkDiscountCode(code: unknown): Promise<DiscountCodeCheck> {
  if ((await checkPublicFormLimit({ headers: await headers(), key: "code-check" })) === "limited") {
    return { status: "rate-limited" }
  }

  const normalized = normalizeDiscountCode(code)
  let supabase
  try {
    supabase = publicFormClient()
  } catch (error) {
    console.error("Discount code check: Supabase is not configured", error)
    return { status: "unavailable" }
  }
  if (!supabase) return { status: "unavailable" }

  let estimate
  try {
    estimate = await estimateFormDiscountCode(supabase, normalized ?? "")
  } catch (error) {
    console.error("Discount code check failed", error)
    return { status: "unavailable" }
  }
  if (!estimate.ok) return { status: "unavailable" }
  return { status: estimate.data.state, amount: estimate.data.amount }
}
