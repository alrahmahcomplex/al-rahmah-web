import type { IconName } from "@/components/icons"
import { FEE_ANNOUNCEMENT_TEMPLATE_ID, renderFeeAnnouncement } from "@/lib/activity-messages"
import type { Permission } from "@/lib/permissions"
import type { ActivityLead, ActivityRow, Done, FollowUpMethod } from "@/lib/services/home-activity"
import type { Relationship } from "@/lib/services/leads"
import type { PaymentType } from "@/lib/services/school-fee-payments"
import { buildWhatsAppLink } from "@/lib/whatsapp"

import { leadTabHref } from "../applicants/[id]/tabs"
import { checkInHref, mayCheckIn } from "../check-in/permissions"

// Home's Activity log: each row as prototype HVYEGfBB17CBXUgsa3Byps v2 draws
// it (approved 2026-12-02), with its next step for the staff who may take it,
// or, once someone took it, who did.

/** The row's next step: a page to open, or one of the log's own steps. */
export type ActivityStep =
  | { type: "link"; label: string; href: string }
  // #431: one press records the reminder.
  | { type: "remind"; label: string; requestId: string }
  // #432: opens the message to send.
  | { type: "proof"; label: string; requestId: string }
  // #433: opens the message for the group.
  | { type: "announce"; label: string; paymentId: string; message: string; templateId: string; whatsappHref: string | null }

export type ActivityNote = { tone: "info" | "wait" | "good"; text: string }

export type ActivityView = {
  key: string
  /** "08:05", "All day" or "Today" on the day shown; a date such as "6 Nov" for a task still waiting from before. */
  time: string
  /** The row is a task still open from an earlier day (today only). */
  waiting: boolean
  icon: IconName
  task: string
  /** Who, then what about, joined with " · ". */
  who: string
  about: string | null
  details: string
  /** The button in the Next column, and the sheet's first. */
  action: ActivityStep | null
  /** A second step the sheet offers. */
  more: ActivityStep | null
  /** Who already took the row's step, in place of a button: "Called by REHEMA M. on 27 Nov". */
  done: string | null
  /** "Admission form", a staff member's name, or nothing for rows that keep no such record. */
  recordedBy: string | null
  note: ActivityNote | null
}

/** today: Tanzania's today; day: the day the log shows. */
export type ActivityContext = { today: string; day: string; permissions: readonly Permission[] }

const ZONE = "Africa/Dar_es_Salaam"
const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const DAY_OF = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
const SHORT = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" })
const LONG = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" })
const MONEY = new Intl.NumberFormat("en-GB")

const dateOnly = (day: string) => new Date(`${day}T00:00:00Z`)
/** "6 Nov". */
export const shortDate = (day: string) => SHORT.format(dateOnly(day))
/** "6 November". */
export const longDate = (day: string) => LONG.format(dateOnly(day))
/** "Rehema Mussa" → "REHEMA M.": staff as the log names them, in capitals like every name. */
export function shortStaffName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const short = words.length > 1 ? `${words[0]} ${words[words.length - 1][0]}.` : (words[0] ?? name)
  return short.toUpperCase()
}

/** The Tanzania calendar day of an instant, YYYY-MM-DD. */
export const tanzaniaDayOf = (at: string) => DAY_OF.format(new Date(at))
/** The Tanzania clock time of an instant, "08:05". */
export const clockOf = (at: string) => CLOCK.format(new Date(at))

/** "today at 10:42", or "on 27 Nov" for an earlier day. */
export function whenSaid(at: string, today: string): string {
  const day = tanzaniaDayOf(at)
  return day === today ? `today at ${clockOf(at)}` : `on ${shortDate(day)}`
}

const has = (context: ActivityContext, ...needed: Permission[]) => needed.every((permission) => context.permissions.includes(permission))

const PAYMENT_WORDS: Record<PaymentType, string> = {
  full_payment: "full payment",
  initial_deposit: "initial deposit",
  first_instalment: "first instalment",
  second_instalment: "second instalment",
  third_instalment: "third instalment",
}

const DISCOUNT = {
  sibling: { task: "Sibling discount request", name: "Sibling 10%" },
  staff_child: { task: "Staff child discount request", name: "Staff child 25%" },
  qualified_orphan: { task: "Qualified orphan discount request", name: "Qualified orphan 100%" },
} as const

const INSTALMENT = { first: "First", second: "Second", third: "Third" } as const

const RELATION_WORDS: Record<Exclude<Relationship, "Other">, string> = { Mother: "mother", Father: "father", Guardian: "guardian" }

/** "mother", or an Other custodian's own description in small letters. */
function relationOf(row: { relationship: Relationship | null; relationshipDescription: string | null }): string {
  if (row.relationship === null) return "family"
  return row.relationship === "Other" ? (row.relationshipDescription ?? "custodian").toLowerCase() : RELATION_WORDS[row.relationship]
}

/** "Yusuf, Mariam and Ali" for any number of names. */
export function listed(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? ""
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
const percent = (score: number) => `${Number.isInteger(score) ? score : score.toFixed(1)}%`
const pageOf = (lead: ActivityLead, tab: Parameters<typeof leadTabHref>[1], anchor?: string) => leadTabHref(lead.leadId, tab, anchor)
const staff = (name: string | null) => (name ? shortStaffName(name) : "Someone")
const sentence = (text: string | null) => (text ? (/[.!?]$/.test(text) ? text : `${text}.`) : "")
const joined = (...parts: string[]) => parts.filter(Boolean).join(" ")

/** "Called by REHEMA M. on 27 Nov". */
const doneBy = (verb: string, step: Done) => `${verb} by ${staff(step.by)} on ${shortDate(tanzaniaDayOf(step.at))}`

const CONTACT: Record<FollowUpMethod, (by: string, relation: string) => string> = {
  "Phone call": (by, relation) => `${by} called the ${relation}.`,
  WhatsApp: (by, relation) => `${by} wrote to the ${relation} on WhatsApp.`,
  SMS: (by, relation) => `${by} sent the ${relation} an SMS.`,
  "In-person": (by, relation) => `${by} met the ${relation} at the school.`,
}

/** What the parent said on a seat call, as Follow-ups' chips say it. */
function seatCallSaid(outcome: string, promisedOn: string | null): string {
  switch (outcome) {
    case "pays_by_date":
      return promisedOn ? `Pays by ${shortDate(promisedOn)}.` : "Pays by a date."
    case "whole_fee_by_date":
      return promisedOn ? `Pays the whole fee by ${shortDate(promisedOn)}.` : "Pays the whole fee by a date."
    case "no_date":
      return "No date given."
    case "refund":
      return "Wants the money back."
    case "leaves":
      return "Leaves the school."
    default:
      return ""
  }
}

/** The time column: a waiting task's date, or the time on the day shown. */
function timeFor(row: ActivityRow, context: ActivityContext, allDay: boolean, dated: boolean): string {
  if (row.waiting) return shortDate(tanzaniaDayOf(row.at))
  if (allDay) return "All day"
  if (dated) return context.day === context.today ? "Today" : "All day"
  return clockOf(row.at)
}

const plain = { more: null, done: null, note: null } as const

/** One row of the log as the signed-in staff member sees it. */
export function activityView(row: ActivityRow, context: ActivityContext): ActivityView {
  const { today } = context
  const base = { key: `${row.kind}:${row.id}`, waiting: row.waiting }
  switch (row.kind) {
    case "expected": {
      const first = row.children[0]
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, true, false),
        icon: "checkin",
        task: "Expected at the desk",
        who: listed(row.children.map((child) => child.studentName)),
        about: listed(row.children.map((child) => child.className)),
        details: `Sent the Admission form on ${longDate(row.sentOn)}. Check them in when they arrive.`,
        // Check-in opens for staff who may check in (#309); anyone else who records visits gets the record.
        action: !first
          ? null
          : mayCheckIn(context.permissions)
            ? { type: "link", label: "Check in", href: checkInHref(first.leadId) }
            : has(context, "visits.record")
              ? { type: "link", label: "Check in", href: pageOf(first, "overview") }
              : null,
        recordedBy: "Admission form",
      }
    }
    case "new_application": {
      const open = row.status !== "Declined" && row.closure === null
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "register",
        task: "New application",
        who: row.studentName,
        about: row.className,
        details: row.referralCode
          ? `Sent from the Admission form with Discount code ${row.referralCode}. Invite the family to the school.`
          : "Sent from the Admission form, no Discount code. Invite the family to the school.",
        action:
          open && !row.called && has(context, "follow_ups.record")
            ? { type: "link", label: "Call the family", href: pageOf(row, "follow-ups", "lead-follow-ups") }
            : null,
        done: row.called ? doneBy("Called", row.called) : null,
        recordedBy: "Admission form",
      }
    }
    case "checked_in":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "checkin",
        task: "Checked in at the desk",
        who: row.studentName,
        about: row.className,
        // sentence(): a short name already ends with its full stop.
        details: sentence(row.registered ? `Registered at the desk by ${staff(row.checkedInBy)}` : `Checked in by ${staff(row.checkedInBy)}`),
        action: null,
        recordedBy: row.checkedInBy,
      }
    case "follow_up_logged":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "followups",
        task: "Follow-up logged",
        who: row.studentName,
        about: row.className,
        details: joined(row.method ? CONTACT[row.method](staff(row.contactedBy), relationOf(row)) : "", sentence(row.comment)),
        action: null,
        recordedBy: row.contactedBy,
      }
    case "seat_call":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "seats",
        task: "Follow-up logged",
        who: row.studentName,
        about: row.className,
        details: joined(
          `${row.call === "orange" ? "Orange seat call" : "Lost seat call"}: ${staff(row.calledBy)} called.`,
          seatCallSaid(row.outcome, row.promisedOn),
          sentence(row.note),
        ),
        action: null,
        recordedBy: row.calledBy,
      }
    case "call_back": {
      const when = row.called
        ? `Due ${longDate(row.dueOn)}`
        : row.dueOn === today
          ? "Due today"
          : row.dueOn < today
            ? `Overdue since ${longDate(row.dueOn)}`
            : `Due ${longDate(row.dueOn)}`
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, true),
        icon: "followups",
        task: "Call back",
        who: row.custodianName,
        about: `${relationOf(row)} of ${firstName(row.studentName)}`,
        details: row.note ? `${when}: ${row.note}` : `${when}.`,
        action: !row.called && has(context, "follow_ups.record") ? { type: "link", label: "Call", href: pageOf(row, "follow-ups", "lead-follow-ups") } : null,
        done: row.called ? doneBy("Called", row.called) : null,
        recordedBy: row.called?.by ?? null,
      }
    }
    case "result_ready":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, true),
        icon: "interviews",
        task: "Interview result ready",
        who: row.studentName,
        about: row.className,
        details: row.changedSinceSent
          ? `${row.result} with ${percent(row.score)}. The family has the earlier result. Send the corrected one.`
          : `${row.result} with ${percent(row.score)}. The family hasn’t been told yet.`,
        action: has(context, "results.send") ? { type: "link", label: "Release the result", href: pageOf(row, "interview", "result-release") } : null,
        recordedBy: null,
      }
    case "result_sent":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "chat",
        task: "Result sent to the family",
        who: row.studentName,
        about: row.className,
        details: `${row.result} with ${percent(row.score)}. Sent by ${row.channel === "sms" ? "SMS" : "WhatsApp"} to the ${relationOf(row)}.`,
        action: null,
        recordedBy: row.sentBy,
      }
    case "discount_request":
      return discountRequestView(row, context, base)
    case "discount_decided": {
      const words = DISCOUNT[row.discount]
      const granted = row.state === "granted"
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "discounts",
        task: granted ? "Discount approved" : "Discount refused",
        who: row.studentName,
        about: row.className,
        details: granted
          ? sentence(`${words.name}, approved by ${staff(row.decidedBy)}`)
          : row.refusalReason
            ? `${words.name}, refused by ${staff(row.decidedBy)}: ${sentence(row.refusalReason)}`
            : sentence(`${words.name}, refused by ${staff(row.decidedBy)}`),
        action: null,
        recordedBy: row.decidedBy,
      }
    }
    case "re_application":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "reapps",
        task: "Re-application to review",
        who: row.studentName,
        about: row.className,
        details:
          row.differingFields.includes("class_name") && row.askedClass !== row.className
            ? `Sent the form again and asks for ${row.askedClass} instead of ${row.className}.`
            : "Sent the form again.",
        action: !row.reviewed && has(context, "leads.edit") ? { type: "link", label: "Review", href: `/staff/re-applications/${row.id}` } : null,
        done: row.reviewed ? doneBy("Reviewed", row.reviewed) : null,
        recordedBy: "Admission form",
      }
    case "fee_paid":
      return feePaidView(row, context, base)
    case "refund":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, false, false),
        icon: "fees",
        task: "Refund recorded",
        who: row.studentName,
        about: row.className,
        details: joined(`TZS ${MONEY.format(row.amount)} refunded.`, sentence(row.note)),
        action: null,
        recordedBy: row.recordedBy,
      }
    case "instalment_due":
      return {
        ...base,
        ...plain,
        time: timeFor(row, context, true, false),
        icon: "fees",
        task: `${INSTALMENT[row.instalment]} instalment due`,
        who: row.owing === 1 ? "1 student" : `${row.owing} students`,
        about: row.owing === 1 ? "still owes it" : "still owe it",
        details: `Due on the ${row.enrollmentYear} Fee schedule. ${row.owing} of ${row.students} ${row.students === 1 ? "student" : "students"} ${row.owing === 1 ? "hasn’t" : "haven’t"} paid it in full.`,
        action: null,
        recordedBy: null,
      }
  }
}

type Base = { key: string; waiting: boolean }

function discountRequestView(row: Extract<ActivityRow, { kind: "discount_request" }>, context: ActivityContext, base: Base): ActivityView {
  const { today } = context
  const words = DISCOUNT[row.discount]
  const decides = has(context, "discounts.approve")
  const edits = has(context, "leads.edit")
  const pending = row.state === "pending"
  const sibling = row.discount === "sibling"
  const remindedToday = row.reminded !== null && tanzaniaDayOf(row.reminded.at) === today
  const proof = (label: string): ActivityStep => ({ type: "proof", label, requestId: row.id })
  const askLabel = row.asked ? "Ask again" : "Ask the parents for proof"

  let action: ActivityStep | null = null
  let more: ActivityStep | null = null
  let done: string | null = null
  if (!pending) {
    done = row.state === "withdrawn" ? "Withdrawn" : row.decided ? doneBy(row.state === "granted" ? "Approved" : "Refused", row.decided) : null
  } else if (decides) {
    action = { type: "link", label: "Approve or refuse", href: "/staff/discounts" }
    if (sibling) more = proof(askLabel)
  } else if (sibling && edits) {
    // An Officer's Sibling row: ask the parents, and after that say when.
    if (row.asked) {
      done = `Parents asked ${whenSaid(row.asked.at, today).replace(/ at \d\d:\d\d$/, "")}`
      more = proof(askLabel)
    } else action = proof(askLabel)
  } else if (!sibling && edits) {
    if (remindedToday) done = "Reminded today"
    else action = { type: "remind", label: "Remind the manager", requestId: row.id }
  }

  // The Manager reads who reminded them and when the parents were asked.
  const extra =
    pending && decides
      ? joined(
          row.reminded ? `${staff(row.reminded.by)} reminded you ${whenSaid(row.reminded.at, today)}.` : "",
          row.asked ? `Parents asked for proof ${whenSaid(row.asked.at, today)}.` : "",
        )
      : ""
  const siblingOf = sibling && row.siblingName ? ` Sibling of ${row.siblingName}.` : ""

  let note: ActivityNote | null = null
  if (pending) {
    note = {
      tone: "wait",
      text: decides
        ? "You can approve or refuse this request."
        : sibling
          ? "Only the Admissions Manager can approve this. Ask the family to bring proof that the children are siblings."
          : "Only the Admissions Manager can approve this.",
    }
  }

  return {
    ...base,
    time: timeFor(row, context, false, false),
    icon: "discounts",
    task: words.task,
    who: row.studentName,
    about: row.className,
    details: joined(`${words.name}: ${sentence(row.note)}${siblingOf}`, extra),
    action,
    more,
    done,
    recordedBy: row.requestedBy,
    note,
  }
}

function feePaidView(row: Extract<ActivityRow, { kind: "fee_paid" }>, context: ActivityContext, base: Base): ActivityView {
  const her = row.gender === "Girl" ? "Her" : row.gender === "Boy" ? "His" : "The"
  const she = row.gender === "Girl" ? "She took" : row.gender === "Boy" ? "He took" : "Took"
  const first = row.first ? joined(`${her} first payment this year.`, row.seat ? `${she} a seat in ${row.seat}.` : "") : ""
  const mayAnnounce = has(context, "leads.edit", "payments.view")
  let action: ActivityStep | null = null
  if (row.first && row.open && !row.currentStudent && !row.beforeAnnouncing && !row.announced && mayAnnounce) {
    const message = renderFeeAnnouncement({ studentName: row.studentName, className: row.className })
    const link = buildWhatsAppLink(message)
    action = {
      type: "announce",
      label: "Announce in group",
      paymentId: row.id,
      message,
      templateId: FEE_ANNOUNCEMENT_TEMPLATE_ID,
      whatsappHref: link.ok ? link.data : null,
    }
  }
  return {
    ...base,
    time: timeFor(row, context, false, false),
    icon: "fees",
    task: "School fee paid",
    who: row.studentName,
    about: row.className,
    details: joined(`TZS ${MONEY.format(row.amount)}, ${PAYMENT_WORDS[row.paymentType]}.`, first),
    action,
    more: null,
    done: row.announced ? `Announced by ${staff(row.announced.by)}` : null,
    recordedBy: row.recordedBy,
    note: action ? { tone: "info", text: "Welcome the family in the parents’ WhatsApp group. Name and class only." } : null,
  }
}
