"use server"

import { revalidatePath } from "next/cache"

import type { LastNameFrom } from "@/lib/names"
import { getCellChange, previewLeadFee, saveLeadCells, type CellRefusal, type LeadCellChange, type LeadCellField } from "@/lib/services/lead-cells"
import { getLeadFatherAndSchool } from "@/lib/services/lead-details"
import { getStaffUser } from "@/lib/services/staff-auth"
import { getGenderOutlook, getSeatOutlook, type StreamTakes } from "@/lib/services/streams"
import { STUDENT_GENDERS, type LeadClass, type StudentGender } from "@/lib/services/leads"
import { createClient } from "@/utils/supabase/server"

import { revalidateLeads } from "../applicants/[id]/father-save"
import { movesSeats } from "./rules"

// The Interviews table's edit mode (#799, spec #794): saving the changed
// cells, what the Save check reads first, and the name sheet's details.
// Server Actions take input from anyone who can post to them, so the shape
// is checked here; the database checks each cell's permission, the school
// split and every rule (save_lead_cells, preview_lead_fee, lead_cell_change).

// Saves stop starting students after this, so the action ends well inside
// the page's 60-second maxDuration. The students not reached come back as
// not tried, and their changes stay as drafts.
const SAVE_BUDGET_MS = 45_000
// Students whose changes move no seat save this many at once.
const AT_ONCE = 4
const MOST_ROWS = 2000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const FIELDS: readonly LeadCellField[] = ["class_name", "day_or_boarding", "gender", "interviewed_on", "result", "score", "interview_fee"]
const EDIT_PERMISSIONS = ["leads.edit", "interviews.record", "interview_payments.record"] as const

const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value)

export type CellSaveRow = {
  // The row's key on the screen: the interview's id.
  rowId: string
  leadId: string
  interviewId: string
  changes: LeadCellChange[]
}

export type CellResult =
  | { field: LeadCellField; outcome: "saved" }
  | {
      field: LeadCellField
      outcome: "refused"
      code: CellRefusal
      reason?: string
      // For stale: the value now, and who changed it when that can be read.
      now?: unknown
      changedBy?: { staffName: string | null; changedAt: string } | null
    }

export type RowSaveOutcome =
  | { rowId: string; status: "done"; cells: CellResult[]; assigneeCleared: string | null }
  // Refused whole: the student moved to a school the caller can't see, can't be found, or the role can't save.
  | { rowId: string; status: "refused"; reason: "no_access" | "not_found" | "forbidden" }
  // The budget ran out before this student, or the save failed for a moment: the changes stay to save again.
  | { rowId: string; status: "not_tried" }

export type SaveCellsOutcome = { ok: true; rows: RowSaveOutcome[] } | { ok: false; reason: "not_read" | "forbidden" | "signed_out" | "unavailable" }

function validValue(field: LeadCellField, value: unknown): boolean {
  if (value === null) return true
  if (field === "score") return typeof value === "number" && Number.isFinite(value)
  if (typeof value !== "string" || value.length === 0 || value.length > 40) return false
  return field !== "interviewed_on" || DAY.test(value)
}

function rowsOf(input: unknown): CellSaveRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MOST_ROWS) return null
  const rows: CellSaveRow[] = []
  const seen = new Set<string>()
  for (const row of input as unknown[]) {
    if (!row || typeof row !== "object") return null
    const { rowId, leadId, interviewId, changes } = row as Record<string, unknown>
    if (!isId(rowId) || !isId(leadId) || !isId(interviewId) || seen.has(rowId)) return null
    seen.add(rowId)
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > FIELDS.length) return null
    const fields = new Set<string>()
    for (const change of changes as unknown[]) {
      if (!change || typeof change !== "object") return null
      const { field, from, to } = change as Record<string, unknown>
      if (!FIELDS.includes(field as LeadCellField) || fields.has(field as string)) return null
      if (!validValue(field as LeadCellField, from) || !validValue(field as LeadCellField, to)) return null
      fields.add(field as string)
    }
    rows.push({
      rowId,
      leadId,
      interviewId,
      changes: (changes as LeadCellChange[]).map(({ field, from, to }) => ({ field, from, to }) as LeadCellChange),
    })
  }
  return rows
}

/**
 * Saves the table's changes, one call per student. Students whose changes
 * move seats go one at a time, the others up to four at once. Each student's
 * answer says which cells saved and which were refused, and for a cell
 * someone else changed, who and when.
 */
export async function saveInterviewCells(input: CellSaveRow[]): Promise<SaveCellsOutcome> {
  const rows = rowsOf(input)
  if (!rows) return { ok: false, reason: "not_read" }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok) return { ok: false, reason: staff.error === "signed-out" ? "signed_out" : staff.error === "unavailable" ? "unavailable" : "forbidden" }
  if (!EDIT_PERMISSIONS.some((permission) => staff.data.permissions.includes(permission))) return { ok: false, reason: "forbidden" }

  const started = Date.now()
  const outcomes = new Map<string, RowSaveOutcome>()

  const saveOne = async (row: CellSaveRow): Promise<RowSaveOutcome> => {
    try {
      const saved = await saveLeadCells(supabase, row.leadId, row.interviewId, row.changes)
      if (!saved.ok) {
        if (saved.error === "no_access" || saved.error === "not_found" || saved.error === "forbidden") return { rowId: row.rowId, status: "refused", reason: saved.error }
        return { rowId: row.rowId, status: "not_tried" }
      }
      const cells: CellResult[] = []
      for (const cell of saved.data.cells) {
        if (cell.outcome === "refused" && cell.code === "stale") {
          const change = await getCellChange(supabase, row.leadId, row.interviewId, cell.field)
          const changedBy = change.ok && change.data ? { staffName: change.data.staffName, changedAt: change.data.changedAt } : null
          cells.push({ ...cell, changedBy })
        } else cells.push(cell)
      }
      return { rowId: row.rowId, status: "done", cells, assigneeCleared: saved.data.assigneeCleared }
    } catch (error) {
      console.error("Could not save a student's table cells", error)
      return { rowId: row.rowId, status: "not_tried" }
    }
  }
  const inTime = () => Date.now() - started < SAVE_BUDGET_MS

  // Seat moves one at a time, so two students never race for the last seat of a stream.
  const seatRows = rows.filter((row) => movesSeats(row.changes))
  const otherRows = rows.filter((row) => !movesSeats(row.changes))
  for (const row of seatRows) {
    if (!inTime()) break
    outcomes.set(row.rowId, await saveOne(row))
  }
  let next = 0
  const lane = async () => {
    while (next < otherRows.length && inTime()) {
      const row = otherRows[next++]
      outcomes.set(row.rowId, await saveOne(row))
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, otherRows.length) }, lane))

  const answer = rows.map((row) => outcomes.get(row.rowId) ?? { rowId: row.rowId, status: "not_tried" as const })
  const cells = answer.flatMap((row) => (row.status === "done" ? row.cells : []))
  // One line per save: counts and ids only.
  console.info(
    JSON.stringify({
      event: "interview_cells_saved",
      staffId: staff.data.id,
      students: rows.length,
      saved: cells.filter((cell) => cell.outcome === "saved").length,
      refused: cells.filter((cell) => cell.outcome === "refused").length,
      refusedWhole: answer.filter((row) => row.status === "refused").length,
      notTried: answer.filter((row) => row.status === "not_tried").length,
      ms: Date.now() - started,
      leadIds: rows.map((row) => row.leadId),
    }),
  )

  const touched = rows.filter((row) => outcomes.get(row.rowId)?.status === "done").map((row) => row.leadId)
  if (touched.length) {
    revalidateLeads(touched)
    revalidatePath("/staff/interviews")
  }
  return { ok: true, rows: answer }
}

export type CheckAsk = {
  rowId: string
  leadId: string
  // The drafted Class and Day or boarding, or null when not changed.
  className: LeadClass | null
  dayOrBoarding: string | null
  // Whether Class or Gender changed, so the student's stream seat is read.
  seat: boolean
  // The student's gender, drafted or saved: the seat is read with it when the role can't see payments.
  gender: StudentGender | null
}

export type CheckRead = {
  rowId: string
  // The School fee before and after, in whole TZS; null when it doesn't change or can't be shown.
  fee: { from: number; to: number } | null
  // The assignee a Class change would remove, by name.
  assigneeCleared: string | null
  // The stream seat the student holds now.
  seat: { className: LeadClass; label: string; takes: StreamTakes } | null
}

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
