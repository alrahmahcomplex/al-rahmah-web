"use server"

import { revalidatePath } from "next/cache"

import { applyReApplicationFatherName, reApplicationFather } from "@/lib/services/re-application-apply"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { askBeforeFatherSave, saveFather, type FatherAnswer, type FatherOutcome } from "../../applicants/[id]/father-save"
import { detailRefusal } from "../../applicants/[id]/sibling-outcome"
import { applyOutcome } from "./apply-outcome"

// Apply on the Father's full name row of a Re-application (#421; prototype
// R7iqdhBfR5fPRu12jTbxMz). It saves the name the family sent through the
// lead's own father's-name save, so a name close to a sibling's asks "One
// name, or two?" first. A name that would take the child out of the sibling
// count asks first too (`ask-different`); `confirmed` is the staff member's
// Apply this name. Server Actions take input from anyone who can post to
// them, so the shape is checked here, and the database then checks the
// permission and every rule.

const NOT_READ = {
  status: "refused",
  message: "Some details could not be read. Reload the page and try again.",
} as const
const ANSWERS: readonly unknown[] = ["typo-mine", "typo-theirs", "different"]

export async function applyFatherAction(
  reApplicationId: string,
  answer: FatherAnswer | null,
  siblingFather: string | null,
  confirmed: boolean,
): Promise<FatherOutcome> {
  if (typeof reApplicationId !== "string" || typeof confirmed !== "boolean") return NOT_READ
  if (answer !== null && !ANSWERS.includes(answer)) return NOT_READ
  if (siblingFather !== null && typeof siblingFather !== "string") return NOT_READ
  if (answer === "typo-theirs" && siblingFather === null) return NOT_READ

  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return detailRefusal({ kind: "forbidden" })

  const found = await reApplicationFather(supabase, reApplicationId)
  if (!found.ok) {
    const refused = applyOutcome(found.error)
    return {
      status: "refused",
      message: refused.status === "refused" ? refused.message : NOT_READ.message,
    }
  }
  const { leadId, fatherFullName } = found.data

  if (answer === null && !confirmed) {
    const ask = await askBeforeFatherSave(supabase, leadId, fatherFullName)
    if (ask) return ask
  }

  // The database reads the name from the re-application again as it saves,
  // so a form marked Not this child since is refused, never applied.
  const outcome = await saveFather(supabase, staff.data.permissions, leadId, fatherFullName, answer, siblingFather, (change) =>
    applyReApplicationFatherName(supabase, reApplicationId, change),
  )
  // This comparison, and the queue's Matches now, change with the lead.
  if (outcome.status !== "refused" && outcome.status !== "question") revalidatePath("/staff/re-applications", "layout")
  if (outcome.status !== "saved") return outcome
  if (answer === "typo-theirs" && siblingFather)
    return {
      status: "saved",
      message: `Kept ${siblingFather}, the name on file. Still siblings.`,
    }
  if (answer === null)
    return {
      status: "saved",
      message: "Father’s full name applied to the application.",
    }
  return outcome
}
