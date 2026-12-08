"use server"

import { tzs } from "@/lib/format"
import { COUNTRY_NAMES, onList, OUTSIDE_TANZANIA } from "@/lib/places"
import { correctPreviousSchool, type PreviousSchoolType } from "@/lib/services/lead-details"
import { asNotFound } from "@/lib/services/no-access"
import { explainSiblingGroup } from "@/lib/services/sibling-counts"
import { decideSiblingRequest, previewSiblingGrant, requestSiblingDiscount } from "@/lib/services/sibling-requests"
import { getStaffUser } from "@/lib/services/staff-auth"
import { counts, firstName, type SiblingMemberView } from "@/lib/sibling-group-view"
import { createClient } from "@/utils/supabase/server"

import { REGIONS } from "../../check-in/new/model"
import { revalidateLeads as revalidate, saveFather, type FatherAnswer, type FatherOutcome } from "./father-save"
import { decideRefusal, detailRefusal, requestRefusal, type Refused } from "./sibling-outcome"
import { describeGroupFor, type SiblingPerson } from "./sibling-read"

// The father's name, the previous school and Sibling requests on the lead
// record (#310). Server Actions take input from anyone who can post to
// them, so the shape is checked here, and the database then checks the
// permission and every rule.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value)
const NOT_READ: Refused = { status: "refused", message: "Some details could not be read. Reload the page and try again." }

export type { FatherOutcome } from "./father-save"

export async function saveFatherName(
  leadId: string,
  fatherFullName: string,
  answer: FatherAnswer | null,
  siblingFather: string | null,
): Promise<FatherOutcome> {
  if (!isId(leadId) || typeof fatherFullName !== "string" || fatherFullName.trim() === "") return NOT_READ
  if (answer !== null && answer !== "typo-mine" && answer !== "typo-theirs" && answer !== "different") return NOT_READ
  if (answer === "typo-theirs" && typeof siblingFather !== "string") return NOT_READ

  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return detailRefusal({ kind: "forbidden" })
  return saveFather(supabase, staff.data.permissions, leadId, fatherFullName, answer, siblingFather)
}

export type SchoolInput = { kind: "school"; name: string; type: PreviousSchoolType; region: string; country?: string } | { kind: "not-known" }

export async function savePreviousSchool(leadId: string, school: SchoolInput): Promise<{ status: "saved" } | Refused> {
  if (!isId(leadId) || !school || typeof school !== "object") return NOT_READ
  let country: string | undefined
  if (school.kind === "school") {
    if (typeof school.name !== "string" || school.name.trim().length < 2) {
      return { status: "refused", field: "previous_school_name", message: "Type the school’s name." }
    }
    if ((school.type !== "private" && school.type !== "public") || !REGIONS.includes(school.region)) {
      return { status: "refused", field: "previous_school_type", message: "Choose private or public, and the region." }
    }
    if (school.country !== undefined) {
      if (school.region !== OUTSIDE_TANZANIA || typeof school.country !== "string") {
        return { status: "refused", field: "previous_school_country", message: "Choose the country from the list." }
      }
      const listed = onList(COUNTRY_NAMES, school.country)
      if (!listed) {
        return { status: "refused", field: "previous_school_country", message: "Choose the country from the list." }
      }
      country = listed
    }
  } else if (school.kind !== "not-known") return NOT_READ

  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return detailRefusal({ kind: "forbidden" })
  const saved = await correctPreviousSchool(
    supabase,
    leadId,
    school.kind === "school"
      ? {
          kind: "school",
          name: school.name.trim().replace(/\s+/g, " "),
          type: school.type,
          region: school.region,
          ...(country ? { country } : {}),
        }
      : school,
  )
  if (!saved.ok) return detailRefusal(asNotFound(saved.error, { kind: "not-found" }))
  revalidate([leadId])
  return { status: "saved" }
}

// `requestId` is the sheet's id for this request, the same on every retry.
export async function sendSiblingRequest(leadId: string, note: string, requestId: string): Promise<{ status: "sent" } | Refused> {
  if (!isId(leadId) || !isId(requestId) || typeof note !== "string") return NOT_READ
  const clean = note.trim().replace(/\s+/g, " ")
  if (clean === "") return { status: "refused", field: "note", message: "Write what proof the family will bring." }
  if (clean.length > 1000) return { status: "refused", field: "note", message: "Write what proof the family will bring, in at most 1,000 characters." }

  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("leads.edit")) return requestRefusal({ kind: "forbidden" })
  const sent = await requestSiblingDiscount(supabase, { leadId, note: clean, requestId })
  if (!sent.ok) return requestRefusal(asNotFound(sent.error, { kind: "not-found" }))
  revalidate([leadId])
  return { status: "sent" }
}

export type GrantPreviewView = {
  status: "ready"
  // English only: the Manager reads the group as it would be. Null for a
  // role without leads.view, which sees no group.
  members: (Pick<SiblingMemberView, "leadId" | "firstName" | "chip" | "sentence"> & { feeEditNeeded: boolean })[] | null
  // Null for staff who may not view payments.
  changes: string[] | null
  // The member the request compares the father's name with, for a request
  // that names none: one that counts, else the first other member.
  compareWith: SiblingPerson | null
}

export async function previewGrant(requestId: string, leadId: string): Promise<GrantPreviewView | Refused> {
  if (!isId(requestId) || !isId(leadId)) return NOT_READ
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("discounts.approve")) return decideRefusal("forbidden", "preview")

  const preview = await previewSiblingGrant(supabase, requestId)
  if (!preview.ok) return decideRefusal(asNotFound(preview.error, "not-found"), "preview")
  const { explanation, fullPayerTie, changes } = preview.data
  // "Neema: TZS 1,800,000 becomes TZS 1,620,000.", for staff who may view payments.
  const lines =
    changes &&
    changes.flatMap((c) =>
      c.before !== null && c.after !== null ? [`${c.studentName ? firstName(c.studentName) : "A sibling"}: ${tzs(c.before)} becomes ${tzs(c.after)}.`] : [],
    )
  // A role that may approve discounts without viewing leads sees the fees, not the group.
  if (!explanation) return { status: "ready", compareWith: null, members: null, changes: lines }
  const described = await describeGroupFor(supabase, explanation, leadId, fullPayerTie)
  if (!described) return decideRefusal("unavailable", "preview")
  const others = explanation.members.filter((m) => m.leadId !== leadId)
  const compare = others.find(counts) ?? others[0] ?? null
  const row = compare ? described.leads.get(compare.leadId) : undefined
  return {
    status: "ready",
    compareWith: compare && {
      leadId: compare.leadId,
      firstName: firstName(row?.studentName ?? compare.studentName),
      studentName: row?.studentName ?? compare.studentName,
      father: row?.fatherFullName ?? null,
    },
    members: described.members.map((m) => ({
      leadId: m.leadId,
      firstName: m.firstName,
      chip: m.chip,
      sentence: m.sentence,
      feeEditNeeded: m.notes.some((n) => n.note === "fee_edit_needed"),
    })),
    changes: lines,
  }
}

export async function decideSibling(
  leadId: string,
  requestId: string,
  decision: "grant" | "refuse",
  reason: string | null,
): Promise<{ status: "done" } | Refused> {
  if (!isId(leadId) || !isId(requestId) || (decision !== "grant" && decision !== "refuse")) return NOT_READ
  if (decision === "refuse" && (typeof reason !== "string" || reason.trim() === "")) {
    return { status: "refused", message: "Write why it is refused." }
  }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok || !staff.data.permissions.includes("discounts.approve")) return decideRefusal("forbidden", decision)

  const before = await explainSiblingGroup(supabase, leadId)
  const decided = await decideSiblingRequest(
    supabase,
    requestId,
    decision === "grant" ? { decision: "grant" } : { decision: "refuse", reason: (reason ?? "").trim() },
  )
  if (!decided.ok) return decideRefusal(asNotFound(decided.error, "not-found"), decision)
  revalidate([leadId, ...(before.ok ? before.data.members.map((m) => m.leadId) : [])])
  return { status: "done" }
}
