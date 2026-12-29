"use server"

import type { LastNameFrom } from "@/lib/names"
import { previewLeadFee } from "@/lib/services/lead-cells"
import { getLeadFatherAndSchool } from "@/lib/services/lead-details"
import { STUDENT_GENDERS } from "@/lib/services/leads"
import { getStaffUser } from "@/lib/services/staff-auth"
import { getGenderOutlook, getSeatOutlook } from "@/lib/services/streams"
import { createClient } from "@/utils/supabase/server"

import type { CheckAsk, CheckRead } from "./cells"
import { isId, MOST_ROWS } from "./save"

// What a table's edit mode reads about its students (#799; Interviews and
// Applicants since #820): what the Save check says beside a change, and the
// name sheet's details. Server Actions take input from anyone who can post to
// them, so the shape is checked here; the database checks the permission and
// the school split.

// Students read at once.
const AT_ONCE = 4

/** What the Save check says beside a change: the fee change, the assignee a Class change removes, and the stream seat held now. */
export async function readSaveCheck(input: CheckAsk[]): Promise<CheckRead[] | null> {
  if (!Array.isArray(input) || input.length > MOST_ROWS) return null
  for (const ask of input) {
    if (!ask || typeof ask !== "object" || !isId(ask.rowId) || !isId(ask.leadId)) return null
    if ((ask.className !== null && typeof ask.className !== "string") || (ask.dayOrBoarding !== null && typeof ask.dayOrBoarding !== "string")) return null
    if (typeof ask.seat !== "boolean") return null
    if (ask.gender !== null && !STUDENT_GENDERS.includes(ask.gender)) return null
  }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.view")) return null
  // The seat outlook asks for payments.view; without it, the gender outlook gives the same seat (it asks for leads.edit, which a Class or Gender change needs).
  // The seat held is read whatever gender is asked about, so a student with none given is asked about as a boy.
  const seesPayments = staff.data.permissions.includes("payments.view")
  const seatOf = (ask: CheckAsk) =>
    !ask.seat ? null : seesPayments ? getSeatOutlook(supabase, ask.leadId) : getGenderOutlook(supabase, ask.leadId, ask.gender ?? "Boy")

  const readOne = async (ask: CheckAsk): Promise<CheckRead> => {
    const read: CheckRead = { rowId: ask.rowId, fee: null, assigneeCleared: null, seat: null }
    try {
      const [preview, outlook] = await Promise.all([
        ask.className !== null || ask.dayOrBoarding !== null
          ? previewLeadFee(supabase, ask.leadId, { className: ask.className, dayOrBoarding: ask.dayOrBoarding as never })
          : null,
        seatOf(ask),
      ])
      if (preview?.ok) {
        const { changes, schoolFee, schoolFeeAfter, assigneeCleared } = preview.data
        if (changes && schoolFee !== null && schoolFeeAfter !== null) read.fee = { from: schoolFee, to: schoolFeeAfter }
        read.assigneeCleared = assigneeCleared
      }
      if (outlook?.ok && outlook.data.placed) {
        const { className, label, takes } = outlook.data.placed
        read.seat = { className, label, takes }
      }
    } catch (error) {
      // The check still lists the change; only what else it does is left out.
      console.error("Could not read the Save check's details", error)
    }
    return read
  }
  const reads: CheckRead[] = []
  for (let at = 0; at < input.length; at += AT_ONCE) reads.push(...(await Promise.all(input.slice(at, at + AT_ONCE).map(readOne))))
  return reads
}

export type NameDetails = { ok: true; father: string | null; lastNameFrom: LastNameFrom | null } | { ok: false; message: string }

/** The father's name and last-name choice a student's name sheet starts from, read when the sheet opens. */
export async function readNameDetails(leadId: string): Promise<NameDetails> {
  if (!isId(leadId)) return { ok: false, message: "This student could not be found. Reload the page." }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return { ok: false, message: "Your role can’t make this change." }
  const details = await getLeadFatherAndSchool(supabase, leadId)
  if (!details.ok) {
    return {
      ok: false,
      message: details.error === "not-found" ? "This student could not be found. Reload the page." : "The name could not be loaded. Try again in a moment.",
    }
  }
  return { ok: true, father: details.data.fatherFullName, lastNameFrom: details.data.lastNameFrom }
}
