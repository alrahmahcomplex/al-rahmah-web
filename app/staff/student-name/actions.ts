"use server"

import { revalidatePath } from "next/cache"

import { LAST_NAME_FROM, type LastNameFrom } from "@/lib/names"
import { requirePermission } from "@/lib/services/staff-auth"
import { FATHER_CHOICES, saveStudentName, type FatherChoice, type StudentNameChanges } from "@/lib/services/student-name"
import { createClient } from "@/utils/supabase/server"

import { revalidateLeads } from "../applicants/[id]/father-save"
import { nameSaveRefusal, type NameSaveOutcome } from "./outcome"

// Saves a student's name and the father's name (#797), from the shared name
// sheet and the record's father form. Server Actions take input from anyone
// who can post to them, so the shape is checked here; the database checks
// the permission and every rule.

export type NameChangeInput =
  | {
      kind: "parts"
      firstName: string
      fatherFirst: string
      fatherMiddle: string
      fatherLast: string
      lastNameFrom: LastNameFrom
      // The father's name the screen showed.
      fatherBefore: string | null
    }
  | { kind: "full"; fullName?: string; fatherFullName?: string; fatherBefore: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value)
const text = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= 200
const NOT_READ: NameSaveOutcome = { status: "refused", field: null, message: "Some details could not be read. Reload the page and try again." }

function changesOf(change: NameChangeInput): StudentNameChanges | null {
  if (!change || typeof change !== "object") return null
  if (change.fatherBefore !== null && typeof change.fatherBefore !== "string") return null
  if (change.kind === "parts") {
    if (![change.firstName, change.fatherFirst, change.fatherMiddle, change.fatherLast].every(text)) return null
    if (!(LAST_NAME_FROM as readonly unknown[]).includes(change.lastNameFrom)) return null
    return {
      fatherBefore: change.fatherBefore,
      nameParts: {
        firstName: change.firstName,
        fatherFirst: change.fatherFirst,
        fatherMiddle: change.fatherMiddle,
        fatherLast: change.fatherLast,
        lastNameFrom: change.lastNameFrom,
      },
    }
  }
  if (change.kind !== "full") return null
  const { fullName, fatherFullName } = change
  if (fullName === undefined && fatherFullName === undefined) return null
  if ((fullName !== undefined && !text(fullName)) || (fatherFullName !== undefined && !text(fatherFullName))) return null
  return { fatherBefore: change.fatherBefore, fullName, fatherFullName }
}

// `choice` answers the step: where the new father's name goes, with the id of
// this Sibling request, the same on every retry.
export async function saveName(
  leadId: string,
  change: NameChangeInput,
  choice: { fatherChoice: FatherChoice; requestId: string } | null,
): Promise<NameSaveOutcome> {
  const changes = changesOf(change)
  if (!isId(leadId) || !changes) return NOT_READ
  if (choice !== null && (!choice || !FATHER_CHOICES.includes(choice.fatherChoice) || !isId(choice.requestId))) return NOT_READ

  const supabase = await createClient()
  const allowed = await requirePermission(supabase, "leads.edit")
  if (!allowed.ok) return { status: "refused", field: null, message: "Your role can’t make this change." }

  const saved = await saveStudentName(supabase, leadId, changes, choice)
  if (!saved.ok) return nameSaveRefusal(saved.error)
  revalidateLeads([leadId, ...saved.data.siblingIds])
  revalidatePath("/staff/family")
  return { status: "saved", siblingsWritten: saved.data.siblingsWritten, leftGroup: saved.data.leftGroup, request: saved.data.request }
}
