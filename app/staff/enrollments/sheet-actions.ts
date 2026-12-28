"use server"

import { UUID } from "@/lib/list-board"
import { getLeadFee, type LeadFee } from "@/lib/services/lead-fees"
import { getLead } from "@/lib/services/leads"
import { listPayments, type SchoolFeePayment } from "@/lib/services/school-fee-payments"
import { listRefunds, type SchoolFeeRefund } from "@/lib/services/school-fee-refunds"
import { createClient } from "@/utils/supabase/server"

import { parentRows } from "../applicants/[id]/lead-rows"
import { opensStudentPage } from "../no-access/needs"
import { requireStaff } from "../session"

// What the Enrollments side sheet shows beside the row: the custodian, and
// with payments.view the School fee and the payments as the student's record
// reads them. Read on the caller's session, so a student of a school they
// can't see is not found, and the database checks the money again.

export type SheetMoney = {
  fee: LeadFee
  payments: SchoolFeePayment[]
  refunds: SchoolFeeRefund[]
}

export type SheetDetails = {
  // Name and value; empty for a current student whose file named no parent.
  custodian: [string, string][]
  // null without payments.view.
  money: SheetMoney | null
}

export type SheetOutcome = { ok: true; details: SheetDetails } | { ok: false; message: string }

const NOT_FOUND = "This student could not be found."
const UNAVAILABLE = "This student could not be loaded. Try again in a moment."

export async function loadEnrollmentSheet(leadId: string): Promise<SheetOutcome> {
  if (typeof leadId !== "string" || !UUID.test(leadId)) return { ok: false, message: NOT_FOUND }
  const staff = await requireStaff()
  if (!opensStudentPage(staff)) return { ok: false, message: "You don't have access to enrollments." }

  const supabase = await createClient()
  const seesMoney = staff.permissions.includes("payments.view")
  const [lead, money] = await Promise.all([
    getLead(supabase, leadId),
    seesMoney ? Promise.all([getLeadFee(supabase, leadId), listPayments(supabase, leadId), listRefunds(supabase, leadId)]) : null,
  ])
  if (!lead.ok) return { ok: false, message: lead.error === "not-found" ? NOT_FOUND : UNAVAILABLE }

  let read: SheetMoney | null = null
  if (money) {
    const [fee, payments, refunds] = money
    if (!fee.ok || !payments.ok || !refunds.ok) return { ok: false, message: UNAVAILABLE }
    read = { fee: fee.data, payments: payments.data, refunds: refunds.data }
  }
  return {
    ok: true,
    details: {
      custodian: parentRows(lead.data).filter(([key]) => key !== "WhatsApp"),
      money: read,
    },
  }
}
