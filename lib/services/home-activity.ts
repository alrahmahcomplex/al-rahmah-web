import type { SupabaseClient } from "@supabase/supabase-js"

import type { FeeDiscountKind } from "./discounts"
import type { InterviewResult } from "./interviews"
import type { LeadClass, LeadClosure, LeadStatus, Relationship } from "./leads"
import type { ReApplicationField } from "./re-applications"
import type { Result } from "./result"
import type { PaymentType } from "./school-fee-payments"

// Home's Activity log by day (#406; days and students only since prototype
// HVYEGfBB17CBXUgsa3Byps v2): what happened with the students on one
// Tanzania day, and on today the tasks still open from earlier days. The
// database function home_activity reads it, checking each kind's permission
// itself (see its migration), ten rows a page.

export const ACTIVITY_PER_PAGE = 10
// The highest page asked for. Far beyond any real log, and its offset stays
// inside the database's integer.
export const ACTIVITY_LAST_PAGE = 100_000

export type ActivityLead = {
  leadId: string
  admissionNumber: string
  studentName: string
  className: LeadClass
}

type Timed = {
  id: string
  at: string
  /** A task still open from a day before the day asked for (today only). */
  waiting: boolean
}

type Custodian = { relationship: Relationship | null; relationshipDescription: string | null }

export type DiscountState = "pending" | "granted" | "refused" | "withdrawn"
export type InstalmentName = "first" | "second" | "third"
export type SeatCallKindName = "orange" | "lost"
export type FollowUpMethod = "Phone call" | "WhatsApp" | "SMS" | "In-person"

/** Someone and when, for a step taken on a row. */
export type Done = { by: string | null; at: string }

export type ActivityRow =
  // An Admission form sent in the 7 days before today, naming only its
  // children still Applied and open.
  | (Timed & { kind: "expected"; sentOn: string; children: ActivityLead[] })
  | (Timed &
      ActivityLead & {
        kind: "new_application"
        referralCode: string | null
        status: LeadStatus
        closure: LeadClosure | null
        /** The first call recorded since, if any. */
        called: Done | null
      })
  | (Timed & ActivityLead & { kind: "checked_in"; registered: boolean; checkedInBy: string | null })
  | (Timed & ActivityLead & Custodian & { kind: "follow_up_logged"; method: FollowUpMethod | null; comment: string | null; contactedBy: string | null })
  | (Timed &
      ActivityLead & {
        kind: "seat_call"
        call: SeatCallKindName
        outcome: string
        promisedOn: string | null
        note: string | null
        calledBy: string | null
      })
  | (Timed &
      ActivityLead &
      Custodian & {
        kind: "call_back"
        dueOn: string
        note: string | null
        custodianName: string
        /** Who made the call back, once made. */
        called: Done | null
      })
  | (Timed &
      ActivityLead & {
        kind: "result_ready"
        interviewDate: string
        result: InterviewResult
        score: number
        // True when a release went out and the result or score changed since.
        changedSinceSent: boolean
      })
  | (Timed & ActivityLead & Custodian & { kind: "result_sent"; result: string; score: number; channel: "whatsapp" | "sms"; sentBy: string | null })
  | (Timed &
      ActivityLead & {
        kind: "discount_request"
        discount: FeeDiscountKind
        note: string
        requestedBy: string | null
        state: DiscountState
        decided: Done | null
        siblingName: string | null
        /** The latest reminder to the Manager (#431). */
        reminded: Done | null
        /** The latest time the parents were asked for proof (#432). */
        asked: Done | null
      })
  | (Timed &
      ActivityLead & {
        kind: "discount_decided"
        discount: FeeDiscountKind
        state: "granted" | "refused"
        decidedBy: string | null
        refusalReason: string | null
      })
  | (Timed & ActivityLead & { kind: "re_application"; askedClass: LeadClass; differingFields: ReApplicationField[]; reviewed: Done | null })
  | (Timed &
      ActivityLead & {
        kind: "fee_paid"
        paymentType: PaymentType
        amount: number
        recordedBy: string | null
        /** The child's first school-fee payment of the year. */
        first: boolean
        /** The child's application is still open. */
        open: boolean
        /** A returning student: never welcomed in the group (#433). */
        currentStudent: boolean
        /** Recorded before announcing began: welcomed by hand, if at all. */
        beforeAnnouncing: boolean
        gender: "Boy" | "Girl" | null
        /** "FORM 1 A": where a first payment's child sits now. */
        seat: string | null
        /** In the parents' group (#433). */
        announced: Done | null
      })
  | (Timed & ActivityLead & { kind: "refund"; amount: number; note: string | null; recordedBy: string | null })
  | (Timed & { kind: "instalment_due"; enrollmentYear: number; instalment: InstalmentName; students: number; owing: number })

export type ActivityPage = { rows: ActivityRow[]; total: number; page: number; pageCount: number }

type Row = Record<string, unknown> & { kind: string; id: string; at: string; waiting?: boolean }

const text = (value: unknown): string | null => (typeof value === "string" ? value : null)

function lead(row: Row): ActivityLead {
  return {
    leadId: row.lead_id as string,
    admissionNumber: row.admission_number as string,
    studentName: row.student_name as string,
    className: row.class_name as LeadClass,
  }
}

function custodian(row: Row): Custodian {
  return { relationship: (row.relationship as Relationship | null) ?? null, relationshipDescription: text(row.relationship_description) }
}

function done(by: unknown, at: unknown): Done | null {
  return typeof at === "string" ? { by: text(by), at } : null
}

function toRow(row: Row): ActivityRow | null {
  const base = { id: row.id, at: row.at, waiting: row.waiting === true }
  switch (row.kind) {
    case "expected":
      return { ...base, kind: "expected", sentOn: row.sent_on as string, children: (row.children as Row[]).map(lead) }
    case "new_application":
      return {
        ...base,
        ...lead(row),
        kind: "new_application",
        referralCode: text(row.referral_code),
        status: row.status as LeadStatus,
        closure: (row.closure as LeadClosure | null) ?? null,
        called: done(row.called_by, row.called_at),
      }
    case "checked_in":
      return { ...base, ...lead(row), kind: "checked_in", registered: row.registered === true, checkedInBy: text(row.checked_in_by) }
    case "follow_up_logged":
      return {
        ...base,
        ...lead(row),
        ...custodian(row),
        kind: "follow_up_logged",
        method: (row.method as FollowUpMethod | null) ?? null,
        comment: text(row.comment),
        contactedBy: text(row.contacted_by),
      }
    case "seat_call":
      return {
        ...base,
        ...lead(row),
        kind: "seat_call",
        call: row.call as SeatCallKindName,
        outcome: row.outcome as string,
        promisedOn: text(row.promised_on),
        note: text(row.note),
        calledBy: text(row.called_by),
      }
    case "call_back":
      return {
        ...base,
        ...lead(row),
        ...custodian(row),
        kind: "call_back",
        dueOn: row.due_on as string,
        note: text(row.note),
        custodianName: row.custodian_name as string,
        called: done(row.called_by, row.called_at),
      }
    case "result_ready":
      return {
        ...base,
        ...lead(row),
        kind: "result_ready",
        interviewDate: row.interview_date as string,
        result: row.result as InterviewResult,
        score: Number(row.score),
        changedSinceSent: row.changed_since_sent === true,
      }
    case "result_sent":
      return {
        ...base,
        ...lead(row),
        ...custodian(row),
        kind: "result_sent",
        result: row.result as string,
        score: Number(row.score),
        channel: row.channel === "sms" ? "sms" : "whatsapp",
        sentBy: text(row.sent_by),
      }
    case "discount_request":
      return {
        ...base,
        ...lead(row),
        kind: "discount_request",
        discount: row.discount as FeeDiscountKind,
        note: row.note as string,
        requestedBy: text(row.requested_by),
        state: row.state as DiscountState,
        decided: done(row.decided_by, row.decided_at),
        siblingName: text(row.sibling_name),
        reminded: done(row.reminded_by, row.reminded_at),
        asked: done(row.asked_by, row.asked_at),
      }
    case "discount_decided":
      return {
        ...base,
        ...lead(row),
        kind: "discount_decided",
        discount: row.discount as FeeDiscountKind,
        state: row.state === "refused" ? "refused" : "granted",
        decidedBy: text(row.decided_by),
        refusalReason: text(row.refusal_reason),
      }
    case "re_application":
      return {
        ...base,
        ...lead(row),
        kind: "re_application",
        askedClass: row.asked_class as LeadClass,
        differingFields: (row.differing_fields as ReApplicationField[]) ?? [],
        reviewed: done(row.reviewed_by, row.reviewed_at),
      }
    case "fee_paid":
      return {
        ...base,
        ...lead(row),
        kind: "fee_paid",
        paymentType: row.payment_type as PaymentType,
        amount: Number(row.amount),
        recordedBy: text(row.recorded_by),
        first: row.first === true,
        open: row.open === true,
        currentStudent: row.current_student === true,
        beforeAnnouncing: row.before_announcing === true,
        gender: row.gender === "Boy" || row.gender === "Girl" ? row.gender : null,
        seat: text(row.seat),
        announced: done(row.announced_by, row.announced_at),
      }
    case "refund":
      return { ...base, ...lead(row), kind: "refund", amount: Number(row.amount), note: text(row.note), recordedBy: text(row.recorded_by) }
    case "instalment_due":
      return {
        ...base,
        kind: "instalment_due",
        enrollmentYear: Number(row.enrollment_year),
        instalment: row.instalment as InstalmentName,
        students: Number(row.students),
        owing: Number(row.owing),
      }
    default:
      // A kind a later migration adds before this file knows it.
      console.error(`Unknown activity kind ${row.kind}`)
      return null
  }
}

/**
 * One page (from 1) of the log for `day` (YYYY-MM-DD, Tanzania, never after
 * today). A page past the end comes back empty with the real total.
 * `forbidden` when the caller may not read the log, `invalid_day` for a day
 * the database refuses.
 */
export async function getHomeActivity(
  supabase: SupabaseClient,
  day: string,
  page: number,
): Promise<Result<ActivityPage, "forbidden" | "invalid_day" | "unavailable">> {
  const shownPage = Number.isInteger(page) && page >= 1 ? Math.min(page, ACTIVITY_LAST_PAGE) : 1
  const { data, error } = await supabase.rpc("home_activity", {
    day,
    row_offset: (shownPage - 1) * ACTIVITY_PER_PAGE,
    row_limit: ACTIVITY_PER_PAGE,
  })
  if (error) {
    if (error.message === "not_permitted" || error.code === "42501") return { ok: false, error: "forbidden" }
    if (error.message === "invalid" || error.code === "22007" || error.code === "22008") return { ok: false, error: "invalid_day" }
    console.error("Could not read the activity log", error)
    return { ok: false, error: "unavailable" }
  }
  const answer = data as { total: number; rows: Row[] }
  const rows = answer.rows.map(toRow).filter((row): row is ActivityRow => row !== null)
  return {
    ok: true,
    data: { rows, total: answer.total, page: shownPage, pageCount: Math.max(1, Math.ceil(answer.total / ACTIVITY_PER_PAGE)) },
  }
}
