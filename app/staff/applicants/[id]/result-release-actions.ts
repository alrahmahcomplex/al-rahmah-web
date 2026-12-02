"use server"

import { revalidatePath } from "next/cache"

import { OFFICE_PHONE } from "@/lib/office"
import { asNotFound } from "@/lib/services/no-access"
import { getLatestResultRelease, releaseResult } from "@/lib/services/result-release"
import { sendResultSms } from "@/lib/services/result-sms"
import { smsSender } from "@/lib/services/sms"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"
import { smsClient } from "@/utils/supabase/sms"

import {
  beemSentText,
  releaseRefusal,
  resultSmsRefusal,
  smsNote,
  type BeemOutcome,
  type ReleaseOutcome,
  type SmsReleaseOutcome,
} from "./result-release-outcome"

// Releases the lead's current result by WhatsApp: records the release, then
// hands back the wa.me link for the tab the click opened. A POST, so the
// message and the link never appear in our own URLs, and nothing here logs
// them. The database checks the permission and the whole gate again.
// seenReleases is how many releases the page showed; a send from a page that
// saw fewer than exist is refused, as someone else sent it meanwhile.
export async function sendResultByWhatsApp(
  leadId: string,
  interviewId: string,
  seenReleases: number,
): Promise<ReleaseOutcome> {
  if (typeof leadId !== "string" || typeof interviewId !== "string") return releaseRefusal("not-found")
  if (!isCount(seenReleases)) return releaseRefusal("sent_meanwhile")

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "results.send")
  if (!allowed.ok) return releaseRefusal("forbidden")

  const released = await releaseResult(supabase, interviewId, "whatsapp", { officePhone: OFFICE_PHONE, seenReleases })
  if (!released.ok) return releaseRefusal(asNotFound(released.error, "not-found"))
  revalidatePath(`/staff/applicants/${leadId}`)
  if (released.data.channel !== "whatsapp") return releaseRefusal("unavailable")
  return { status: "released", link: released.data.link }
}

// Releases the lead's current result by SMS: records the release, then hands
// back the short text and the direct phone for staff to send from the office
// phone. Allowed whether or not WhatsApp is offered. Refused like WhatsApp
// when the page saw fewer releases than exist.
export async function sendResultBySms(
  leadId: string,
  interviewId: string,
  seenReleases: number,
): Promise<SmsReleaseOutcome> {
  if (typeof leadId !== "string" || typeof interviewId !== "string") return releaseRefusal("not-found")
  if (!isCount(seenReleases)) return releaseRefusal("sent_meanwhile")

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "results.send")
  if (!allowed.ok) return releaseRefusal("forbidden")

  const released = await releaseResult(supabase, interviewId, "sms", { officePhone: OFFICE_PHONE, seenReleases })
  if (!released.ok) return releaseRefusal(asNotFound(released.error, "not-found"))
  revalidatePath(`/staff/applicants/${leadId}`)
  if (released.data.channel !== "sms") return releaseRefusal("unavailable")
  const { text, phone } = released.data
  return { status: "released", text, phone, note: smsNote(released.data) }
}

// Sends the lead's current result by SMS through Beem. The result is
// released only once Beem takes the SMS, by the staff member who sent it; one
// that didn't go records no release, so staff can try again or copy the text.
// Refused like the other channels when the page saw fewer releases than
// exist, and when the SMS built now differs from the one the page showed
// (shownText): a corrected score or an edited name.
export async function sendResultByBeem(
  leadId: string,
  interviewId: string,
  seenReleases: number,
  shownText: string,
  shownPhone: string,
): Promise<BeemOutcome> {
  if (typeof leadId !== "string" || typeof interviewId !== "string") return releaseRefusal("not-found")
  if (!isCount(seenReleases)) return releaseRefusal("sent_meanwhile")
  if (typeof shownText !== "string") return resultSmsRefusal("changed")
  if (typeof shownPhone !== "string") return resultSmsRefusal("phone_changed")

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "results.send")
  if (!allowed.ok) return releaseRefusal("forbidden")
  const secret = smsClient()
  if (!secret) return releaseRefusal("unavailable")

  const sent = await sendResultSms(supabase, secret, smsSender(), {
    leadId,
    interviewId,
    seenReleases,
    shown: { text: shownText, phone: shownPhone },
    officePhone: OFFICE_PHONE,
  })
  if (!sent.ok) {
    if (sent.error.code === "budget_reached") return { status: "limit", dailyBudget: sent.error.dailyBudget }
    if (sent.error.code === "not_sent") return { status: "not_sent" }
    return resultSmsRefusal(sent.error.code)
  }
  revalidatePath(`/staff/applicants/${leadId}`)

  // The release as recorded, for who sent it and when.
  const release = await getLatestResultRelease(supabase, interviewId)
  const latest = release.ok ? release.data.latest : null
  return {
    status: "sent",
    line: beemSentText({
      phone: sent.data.phone,
      sentAt: latest?.releasedAt ?? new Date().toISOString(),
      sentBy: latest?.releasedBy ?? "you",
    }),
  }
}

// A release count from the page. Anything else is refused like a page that
// missed a release, which a reload fixes.
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}
