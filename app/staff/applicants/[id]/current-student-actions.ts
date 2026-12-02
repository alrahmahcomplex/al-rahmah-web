"use server"

import { revalidatePath } from "next/cache"

import { addCurrentStudentParent, moveCurrentStudent, removeCurrentStudent } from "@/lib/services/current-students"
import { LEAD_CLASSES, type LeadClass } from "@/lib/services/leads"
import { asNotFound } from "@/lib/services/no-access"
import { requirePermission } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import type { CorrectionOutcome } from "./correction-outcome"
import { addParentOutcome, currentStudentOutcome, type CurrentStudentOutcome } from "./current-student-outcome"

// The current student's page (#581): Move to another class and Remove from
// 2027 for staff with current_students.manage, Add a parent for staff with
// leads.edit. Server Actions take input from anyone who can post to them, so
// the shape is checked here; the database checks the rules and the
// permission again.

const isString = (value: unknown): value is string => typeof value === "string"

// A move or removal changes the seats, Home and the Seats pages as well as the record.
function refreshAfterSeatChange(leadId: string) {
  revalidatePath(`/staff/applicants/${leadId}`)
  revalidatePath("/staff/seats", "layout")
  revalidatePath("/staff")
}

export async function removeStudent(leadId: string): Promise<CurrentStudentOutcome> {
  if (!isString(leadId)) return currentStudentOutcome("not_found")
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "current_students.manage")
  if (!allowed.ok) return currentStudentOutcome("forbidden")
  const result = await removeCurrentStudent(supabase, leadId)
  if (!result.ok) return currentStudentOutcome(asNotFound(result.error, "not_found"))
  refreshAfterSeatChange(leadId)
  return { status: "done" }
}

export async function moveStudent(leadId: string, className: LeadClass): Promise<CurrentStudentOutcome> {
  if (!isString(leadId)) return currentStudentOutcome("not_found")
  if (!(LEAD_CLASSES as readonly unknown[]).includes(className)) return currentStudentOutcome("invalid")
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "current_students.manage")
  if (!allowed.ok) return currentStudentOutcome("forbidden")
  const result = await moveCurrentStudent(supabase, leadId, className)
  if (!result.ok) return currentStudentOutcome(asNotFound(result.error, "not_found"))
  refreshAfterSeatChange(leadId)
  return { status: "done" }
}

export async function addParent(leadId: string, fullName: string, phone: string): Promise<CorrectionOutcome> {
  if (!isString(leadId) || !isString(fullName) || !isString(phone)) {
    return { status: "refused", field: null, message: "Some details could not be read. Reload the page and try again." }
  }
  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.edit")
  if (!allowed.ok) return addParentOutcome({ kind: "forbidden" })
  const result = await addCurrentStudentParent(supabase, leadId, { fullName, phone })
  if (!result.ok) return addParentOutcome(asNotFound(result.error, { kind: "not_found" }))
  revalidatePath(`/staff/applicants/${leadId}`)
  return { status: "saved" }
}
