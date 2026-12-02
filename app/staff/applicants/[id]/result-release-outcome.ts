import { formatScore } from "@/lib/result-messages"
import type { ReleaseBlocker, ReleaseError, ResultReleaseRecord } from "@/lib/services/result-release"
import type { ResultSmsRefusal } from "@/lib/services/result-sms"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"

import { tzs } from "./interview-outcome"

// The Result release section's words. Codes never reach the screen.

// Why the result can't be sent yet, in a sentence that says what to do.
export function blockedText(blocked: ReleaseBlocker, amountOwed: number | null): string {
  switch (blocked) {
    case "no_interview":
      return "There is no interview yet, so there is no result to send."
    case "lead_closed":
      return "This application is closed, so its result can't be sent."
    case "no_result":
      return "No result is recorded yet, so there is nothing to send."
    case "not_paid":
      return amountOwed === null
        ? "The result can't be sent until the interview fee is Paid."
        : `The result can't be sent until the interview fee is Paid. The family owes ${tzs(amountOwed)}.`
  }
}

const CHANNELS = { whatsapp: "WhatsApp", sms: "SMS" } as const

// "Sent by WhatsApp on 3 Oct 2026 by Amina", for the last release.
export function releaseLine(release: Pick<ResultReleaseRecord, "channel" | "releasedAt" | "releasedBy">): string {
  const on = formatDate(tanzaniaToday(new Date(release.releasedAt)))
  return `Sent by ${CHANNELS[release.channel]} on ${on} by ${release.releasedBy}`
}

type SentRelease = Pick<ResultReleaseRecord, "channel" | "releasedAt" | "releasedBy" | "result" | "score">

const TANZANIA_TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Africa/Dar_es_Salaam",
})

// What a repeat send's confirmation says about the last release: when, in
// Tanzania, how and by whom, and the result and score it carried.
export function repeatSendText(last: SentRelease, changedSinceSent: boolean): string {
  const at = new Date(last.releasedAt)
  const sent = `It was already sent by ${CHANNELS[last.channel]} on ${formatDate(tanzaniaToday(at))} at ${TANZANIA_TIME.format(at)} by ${last.releasedBy}, as ${last.result}, ${formatScore(last.score)}.`
  return changedSinceSent
    ? `${sent} The result or score has been corrected since, so this sends the corrected result.`
    : `${sent} Send it again only if the family lost the message or changed number.`
}

// The warning above the send buttons when the interview's result or score is
// no longer what the last release carried. It never blocks a send.
export function changedSinceSentText(last: Pick<ResultReleaseRecord, "result" | "score">): string {
  return `The result or score has been corrected since it was last sent, as ${last.result}, ${formatScore(last.score)}. Send it again so the family has the corrected result.`
}

// A stored number as staff read it aloud: +255 700 000 602.
export function spacedPhone(phone: string): string {
  const tanzanian = /^\+255(\d{3})(\d{3})(\d{3})$/.exec(phone)
  return tanzanian ? `+255 ${tanzanian[1]} ${tanzanian[2]} ${tanzanian[3]}` : phone
}

// A note by Send SMS, before and after the send, when the SMS text would cost
// more than the two messages the templates are written for: past two, or with
// a character outside GSM-7, which a name can bring and which makes every
// message shorter. It carries neither the text nor the number.
export function smsNote({ gsm7, segments }: { gsm7: boolean; segments: number }): string | null {
  if (!gsm7) {
    return `A name has a character basic phones may not show, so the SMS text takes ${segments} messages and may cost more than usual.`
  }
  if (segments > 2) return `The SMS text takes ${segments} messages, more than the usual two.`
  return null
}

export type ReleaseRefusal = { status: "refused"; message: string }

// What Send through WhatsApp is told. The link goes only to the tab the click
// opened; it is never put in the page's own address.
export type ReleaseOutcome = { status: "released"; link: string } | ReleaseRefusal

// What Send SMS is told: the text and the number to send it to, once the
// release is recorded.
export type SmsReleaseOutcome = { status: "released"; text: string; phone: string; note: string | null } | ReleaseRefusal

export function releaseRefusal(error: ReleaseError): ReleaseRefusal {
  switch (error) {
    case "forbidden":
      return { status: "refused", message: "Your role can't send interview results." }
    case "not-found":
      return { status: "refused", message: "This interview could not be found. Reload the page." }
    case "lead_closed":
      return { status: "refused", message: "This application is closed, so its result can't be sent. Nothing was sent." }
    case "not_current":
      return {
        status: "refused",
        message: "This is no longer the applicant's current interview, so nothing was sent. Reload the page to see the current result.",
      }
    case "no_result":
      return { status: "refused", message: "This interview has no result to send, so nothing was sent. Reload the page." }
    case "not_paid":
      return {
        status: "refused",
        message: "The interview fee is no longer Paid, so the result can't be sent. Nothing was sent. Reload the page to see the fee.",
      }
    case "no_whatsapp_number":
      return {
        status: "refused",
        message: "None of the parent's numbers can take a WhatsApp link, so nothing was sent. Reload the page.",
      }
    case "too_long":
      return {
        status: "refused",
        message: "The names on this application make the message too long for WhatsApp, so nothing was sent. Check the names.",
      }
    case "sent_meanwhile":
      return {
        status: "refused",
        message: "This result was sent by someone else meanwhile, so nothing was sent. Reload to see it.",
      }
    case "unavailable":
      return { status: "refused", message: "The result could not be sent. Try again in a moment." }
  }
}

// What Send result by SMS is told once Beem has answered: sent, with the line
// the section shows; not sent, so nothing was recorded; or today's SMS used
// up.
export type BeemOutcome =
  | { status: "sent"; line: string }
  | { status: "not_sent" }
  | { status: "limit"; dailyBudget: number }
  | ReleaseRefusal

// "Sent by SMS to +255 712 345 678 today at 14:05, by Asha Mohamed. …"
export function beemSentText({ phone, sentAt, sentBy }: { phone: string; sentAt: string; sentBy: string }): string {
  return `Sent by SMS to ${spacedPhone(phone)} today at ${TANZANIA_TIME.format(new Date(sentAt))}, by ${sentBy}. Beem accepted it; the app can't see whether the phone received it.`
}

export const BEEM_NOT_SENT =
  "The SMS didn't go: Beem didn't answer. Nothing was recorded. Try again, or copy the text and send it from the office phone."

export function beemLimitText(dailyBudget: number, whatsapp: boolean): string {
  return `Today's ${dailyBudget} SMS are used up, so the app can't send this one. It sends again from midnight. For now, ${whatsapp ? "send through WhatsApp, or " : ""}copy the text and send it from the office phone.`
}

export function resultSmsRefusal(error: ResultSmsRefusal): ReleaseRefusal {
  switch (error) {
    case "changed":
      return {
        status: "refused",
        message: "The result or score changed after this page loaded, so nothing was sent. Reload the page to see it.",
      }
    case "phone_changed":
      return {
        status: "refused",
        message: "The parent's phone changed after this page loaded, so nothing was sent. Reload the page to see the new number.",
      }
    case "already_sent":
      return { status: "refused", message: "This result was already sent, so nothing was sent. Reload the page." }
    case "sending_now":
      return {
        status: "refused",
        message: "This result is being sent by SMS right now. Reload in a moment to see whether it went.",
      }
    case "no_sms_number":
      return {
        status: "refused",
        message: "The parent's phone isn't a Tanzanian mobile, so the app can't send the SMS. Nothing was sent. Reload the page.",
      }
    case "too_long":
      return {
        status: "refused",
        message: "The names make this SMS too long to send from the app, so nothing was sent. Copy the text instead.",
      }
    case "not_sent":
      return { status: "refused", message: BEEM_NOT_SENT }
    // Until the No access screens (school split part 6), as not-found.
    case "no_access":
      return releaseRefusal("not-found")
    default:
      return releaseRefusal(error)
  }
}
