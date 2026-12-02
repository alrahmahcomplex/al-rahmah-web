import "server-only"

import { revalidatePath } from "next/cache"

import { sameFatherName, type LastNameFrom } from "@/lib/names"
import type { Permission } from "@/lib/permissions"
import {
  correctFatherFullName,
  getSiblingLeadFacts,
  previewFatherNameChange,
  type FatherNameCorrectionError,
} from "@/lib/services/lead-details"
import { getLeadFee } from "@/lib/services/lead-fees"
import { asNotFound, type NoAccess } from "@/lib/services/no-access"
import type { Result } from "@/lib/services/result"
import { explainSiblingGroup, type SiblingGroupExplanation } from "@/lib/services/sibling-counts"
import { counts, firstName } from "@/lib/sibling-group-view"
import type { SupabaseClient } from "@supabase/supabase-js"

import { formatShillings } from "../../fees/format"
import { detailRefusal, type Refused } from "./sibling-outcome"
import { describeGroupFor, type SiblingPerson } from "./sibling-read"

// Saving a father's full name and working out what it did (#310): the lead
// record's Edit and the Family page's name sheet save through it, and so does
// Apply on a Re-application (#421), which asks first when the name would take
// the child out of the sibling count. The callers check the input and that
// the staff member holds leads.edit; the database checks every rule again.

// The answer to "One name, or two?".
export type FatherAnswer = "typo-mine" | "typo-theirs" | "different"

export type FatherOutcome =
  | { status: "saved"; message: string }
  // Close names: nothing was saved. Ask the desk, then save again with the answer.
  | {
      status: "question"
      fatherFullName: string
      sibling: SiblingPerson
      // First names of the other records holding the sibling's spelling.
      holders: string[]
    }
  // Saved, and the student stopped counting: the names are different now.
  | {
      status: "different"
      father: string
      sibling: SiblingPerson | null
      sentence: string
      moves: string[]
    }
  // Saved as two names at the desk: go straight to the request.
  | { status: "ask-request" }
  // Saved, and the name now matches a sibling's while a request path is open.
  | {
      status: "same-now"
      father: string
      sibling: SiblingPerson
      pending: boolean
    }
  // Nothing saved: the name would take the student out of the sibling count.
  // Apply on a Re-application asks before saving it (#421). `discounted`: the
  // student’s own School fee would rise.
  | {
      status: "ask-different"
      father: string
      sibling: SiblingPerson | null
      moves: string[]
      discounted: boolean
    }
  | Refused

export function revalidateLeads(leadIds: string[]) {
  for (const id of new Set(leadIds)) revalidatePath(`/staff/applicants/${id}`)
  revalidatePath("/staff/applicants")
  revalidatePath("/staff/discounts")
}

// Each lead's student name, father's full name and last-name choice, or null when they
// can't be read.
async function fathersOf(
  supabase: SupabaseClient,
  ids: string[],
): Promise<Map<string, { name: string; father: string | null; lastNameFrom: LastNameFrom | null }> | null> {
  const read = await getSiblingLeadFacts(supabase, ids)
  if (!read.ok) return null
  return new Map(
    [...read.data.values()].map((r) => [
      r.id,
      {
        name: r.studentName,
        father: r.fatherFullName,
        lastNameFrom: r.lastNameFrom,
      },
    ]),
  )
}

// Each member's School fee, for staff who may view payments; null otherwise.
async function feesOf(supabase: SupabaseClient, ids: string[]): Promise<Map<string, number> | null> {
  const reads = await Promise.all(ids.map((id) => getLeadFee(supabase, id)))
  if (reads.some((r) => !r.ok && r.error === "forbidden")) return null
  const fees = new Map<string, number>()
  reads.forEach((r, i) => {
    if (r.ok && r.data.kind === "fee") fees.set(ids[i], r.data.schoolFee)
  })
  return fees
}

export const tzs = (amount: number) => `TZS ${formatShillings(amount)}`

// "Neema: TZS 1,800,000 becomes TZS 1,620,000."
function moves(group: SiblingGroupExplanation, before: Map<string, number> | null, after: Map<string, number> | null): string[] {
  if (!before || !after) return []
  return group.members.flatMap((m) => {
    const a = before.get(m.leadId)
    const b = after.get(m.leadId)
    return a !== undefined && b !== undefined && a !== b ? [`${firstName(m.studentName)}: ${tzs(a)} becomes ${tzs(b)}.`] : []
  })
}

const basisCounts = (basis: string | null | undefined) => basis === "matched" || basis === "typo_confirmed"

// Saves `fatherFullName` on the lead, with the desk's answer when "One name,
// or two?" was asked, and says what changed.
// Saves the father's name with the "One name, or two?" answer, if any.
export type FatherCorrection = (change: {
  answer?: "typo" | "different"
  spelling?: string
}) => Promise<Result<null, FatherNameCorrectionError> | NoAccess>

export async function saveFather(
  supabase: SupabaseClient,
  permissions: Permission[],
  leadId: string,
  fatherFullName: string,
  answer: FatherAnswer | null,
  siblingFather: string | null,
  // The save itself. Apply on a Re-application saves through the
  // re-application (#421); the lead's own Edit corrects the lead.
  correct: FatherCorrection = (change) => correctFatherFullName(supabase, leadId, { fatherFullName, ...change }),
): Promise<FatherOutcome> {
  const seesFees = permissions.includes("payments.view")

  const before = await explainSiblingGroup(supabase, leadId)
  if (!before.ok) return asNotFound(before.error, "not-found") === "not-found" ? detailRefusal({ kind: "not-found" }) : detailRefusal({ kind: "unavailable" })
  const ids = before.data.members.map((m) => m.leadId)
  const hereBefore = before.data.members.find((m) => m.leadId === leadId)
  const feesBefore = seesFees && before.data.groupId ? await feesOf(supabase, ids) : null

  const saved = await correct({
    ...(answer === "different" ? { answer: "different" as const } : {}),
    ...(answer === "typo-mine" ? { answer: "typo" as const, spelling: fatherFullName } : {}),
    ...(answer === "typo-theirs" ? { answer: "typo" as const, spelling: siblingFather ?? "" } : {}),
  })
  if (!saved.ok) {
    if (saved.error === "no_access") return detailRefusal({ kind: "not-found" })
    if (saved.error.kind !== "father-name-question") return detailRefusal(saved.error)
    const question = saved.error
    const people = await fathersOf(supabase, [question.siblingLeadId, ...ids])
    // Nothing was saved yet, so a failed read refuses rather than ask with names missing.
    if (!people) return detailRefusal({ kind: "unavailable" })
    const them = people.get(question.siblingLeadId)
    const holders: string[] = []
    for (const id of ids) {
      if (id !== leadId && sameFatherName(people.get(id)?.father ?? null, question.siblingFatherFullName)) {
        holders.push(firstName(people.get(id)?.name ?? ""))
      }
    }
    return {
      status: "question",
      fatherFullName: question.fatherFullName,
      sibling: {
        leadId: question.siblingLeadId,
        firstName: firstName(them?.name ?? ""),
        studentName: them?.name ?? "",
        father: question.siblingFatherFullName,
        lastNameFrom: them?.lastNameFrom ?? null,
      },
      holders,
    }
  }
  revalidateLeads(ids.concat(leadId))

  if (answer === "different") return { status: "ask-request" }
  if (answer === "typo-mine") {
    const people = await fathersOf(supabase, ids)
    let records = 0
    for (const id of ids) if (sameFatherName(people?.get(id)?.father ?? null, fatherFullName)) records++
    return {
      status: "saved",
      message: people && records > 1 ? `Saved as one name on ${records} records. Still siblings.` : "Saved as one name. Still siblings.",
    }
  }
  if (answer === "typo-theirs") return { status: "saved", message: "Saved as one name. Still siblings." }

  const after = await explainSiblingGroup(supabase, leadId)
  if (!after.ok || !hereBefore || !before.data.groupId) return { status: "saved", message: "Father’s name saved." }
  const hereAfter = after.data.members.find((m) => m.leadId === leadId)
  const people = await fathersOf(
    supabase,
    after.data.members.map((m) => m.leadId),
  )
  if (!people) return { status: "saved", message: "Father’s name saved." }
  const person = (id: string): SiblingPerson => {
    const p = people.get(id)
    return {
      leadId: id,
      firstName: firstName(p?.name ?? ""),
      studentName: p?.name ?? "",
      father: p?.father ?? null,
    }
  }
  const countingOthers = after.data.members.filter((m) => m.leadId !== leadId && counts(m))
  const father = people.get(leadId)?.father ?? fatherFullName

  if (basisCounts(hereBefore.basis) && hereAfter?.basis === "request_needed") {
    const feesAfter = seesFees ? await feesOf(supabase, ids) : null
    const described = await describeGroupFor(supabase, after.data, leadId)
    const mine = described?.members.find((m) => m.here)
    const sibling = countingOthers[0] ?? after.data.members.find((m) => m.leadId !== leadId)
    return {
      status: "different",
      father,
      sibling: sibling ? person(sibling.leadId) : null,
      sentence: mine?.sentence.en ?? "",
      moves: moves(after.data, feesBefore, feesAfter),
    }
  }

  let match: string | null = null
  for (const m of countingOthers) {
    if (sameFatherName(people.get(m.leadId)?.father ?? null, father)) {
      match = m.leadId
      break
    }
  }
  if (match && !hereBefore.legacy && (hereBefore.basis === "request_needed" || hereBefore.basis === "refused")) {
    return {
      status: "same-now",
      father,
      sibling: person(match),
      pending: hereAfter?.pendingRequest != null,
    }
  }
  if (match && basisCounts(hereBefore.basis)) {
    return {
      status: "saved",
      message: `Father’s name saved. Same name as ${person(match).firstName}’s father.`,
    }
  }
  return { status: "saved", message: "Father’s name saved." }
}

// Before Apply saves a father's name from a Re-application (#421): the
// question to ask when the name would take the student out of the sibling
// count, which changing it back later can't undo without the Admissions
// Manager. Null when the save can go ahead, a name close to the group's
// included: the save asks "One name, or two?" itself.
export async function askBeforeFatherSave(supabase: SupabaseClient, leadId: string, fatherFullName: string): Promise<FatherOutcome | null> {
  const preview = await previewFatherNameChange(supabase, leadId, fatherFullName)
  if (!preview.ok) {
    const error = asNotFound(preview.error, { kind: "not-found" })
    return error.kind === "father-name-question" ? null : detailRefusal(error)
  }
  if (!preview.data.stopsCounting) return null

  // Nothing is saved yet, so a failed read refuses rather than ask with names missing.
  const group = await explainSiblingGroup(supabase, leadId)
  if (!group.ok)
    return detailRefusal({
      kind: asNotFound(group.error, "not-found") === "not-found" ? "not-found" : "unavailable",
    })
  const people = await fathersOf(
    supabase,
    group.data.members.map((m) => m.leadId),
  )
  if (!people) return detailRefusal({ kind: "unavailable" })

  const others = group.data.members.filter((m) => m.leadId !== leadId)
  const sibling = others.find(counts) ?? others[0] ?? null
  const nameOf = (id: string) => people.get(id)?.name ?? group.data.members.find((m) => m.leadId === id)?.studentName ?? ""
  return {
    status: "ask-different",
    father: fatherFullName,
    sibling: sibling && {
      leadId: sibling.leadId,
      firstName: firstName(nameOf(sibling.leadId)),
      studentName: nameOf(sibling.leadId),
      father: people.get(sibling.leadId)?.father ?? null,
    },
    moves: (preview.data.fees ?? []).flatMap((fee) =>
      fee.before !== null && fee.after !== null ? [`${firstName(nameOf(fee.leadId))}: ${tzs(fee.before)} becomes ${tzs(fee.after)}.`] : [],
    ),
    discounted: preview.data.feeRises,
  }
}
