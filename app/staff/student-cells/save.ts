import "server-only"

import { revalidatePath } from "next/cache"

import type { Permission } from "@/lib/permissions"
import { getCellChange, saveEnrollmentCells, saveLeadCells, type LeadCellChange, type LeadCellField } from "@/lib/services/lead-cells"
import { getStaffUser } from "@/lib/services/staff-auth"
import { createClient } from "@/utils/supabase/server"

import { revalidateLeads } from "../applicants/[id]/father-save"
import { movesSeats, type CellResult, type CellSaveRow, type RowSaveOutcome, type SaveCellsOutcome } from "./cells"

// Saving the changed student cells of a table (#799; Interviews and
// Applicants since #820). Each page's own Server Action calls it with the
// fields its table has. Server Actions take input from anyone who can post to
// them, so the shape is checked here; the database checks each cell's
// permission, the school split and every rule (save_lead_cells).

// Saves stop starting students after this, so the action ends well inside
// the page's 60-second maxDuration. The students not reached come back as
// not tried, and their changes stay as drafts.
const SAVE_BUDGET_MS = 45_000
// Students whose changes move no seat save this many at once.
const AT_ONCE = 4
export const MOST_ROWS = 2000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

export const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value)

export type CellTable = {
  /** The cells the table has; any other is refused unread. */
  fields: readonly LeadCellField[]
  /** Whether each row is an interview, or a student with none named. */
  interviews: boolean
  /** Any one of them lets a person save here at all. */
  permissions: readonly Permission[]
  /** The Enrollments table: a change that would end the student's enrolment is refused (#827). */
  keepsEnrolment?: boolean
  /** The log line's name. */
  event: string
}

function validValue(field: LeadCellField, value: unknown): boolean {
  if (value === null) return true
  if (field === "score") return typeof value === "number" && Number.isFinite(value)
  if (typeof value !== "string" || value.length === 0 || value.length > 40) return false
  if (field === "assignee") return isId(value)
  return (field !== "interviewed_on" && field !== "follow_up_on") || DAY.test(value)
}

/** A follow-up's reason: words, or none; only a follow-up has one. The database says how long it must be. */
const validReason = (field: LeadCellField, reason: unknown) => reason === undefined || reason === null || (field === "follow_up_on" && typeof reason === "string" && reason.length <= 1000)

function rowsOf(input: unknown, { fields: allowed, interviews }: CellTable): CellSaveRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MOST_ROWS) return null
  const rows: CellSaveRow[] = []
  const seen = new Set<string>()
  for (const row of input as unknown[]) {
    if (!row || typeof row !== "object") return null
    const { rowId, leadId, interviewId, changes } = row as Record<string, unknown>
    if (!isId(rowId) || !isId(leadId) || !(interviews ? isId(interviewId) : interviewId === null) || seen.has(rowId)) return null
    seen.add(rowId)
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > allowed.length) return null
    const fields = new Set<string>()
    for (const change of changes as unknown[]) {
      if (!change || typeof change !== "object") return null
      const { field, from, to, reason } = change as Record<string, unknown>
      if (!allowed.includes(field as LeadCellField) || fields.has(field as string)) return null
      if (!validValue(field as LeadCellField, from) || !validValue(field as LeadCellField, to) || !validReason(field as LeadCellField, reason)) return null
      fields.add(field as string)
    }
    rows.push({
      rowId,
      leadId,
      interviewId: interviewId as string | null,
      changes: (changes as (LeadCellChange & { reason?: string | null })[]).map(({ field, from, to, reason }) => ({ field, from, to, ...(reason ? { reason } : {}) }) as LeadCellChange),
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
export async function saveStudentCells(input: unknown, table: CellTable): Promise<SaveCellsOutcome> {
  const rows = rowsOf(input, table)
  if (!rows) return { ok: false, reason: "not_read" }
  const supabase = await createClient()
  const staff = await getStaffUser(supabase)
  if (!staff.ok) return { ok: false, reason: staff.error === "signed-out" ? "signed_out" : staff.error === "unavailable" ? "unavailable" : "forbidden" }
  if (!table.permissions.some((permission) => staff.data.permissions.includes(permission))) return { ok: false, reason: "forbidden" }

  const started = Date.now()
  const outcomes = new Map<string, RowSaveOutcome>()

  const saveOne = async (row: CellSaveRow): Promise<RowSaveOutcome> => {
    try {
      const saved = await (table.keepsEnrolment ? saveEnrollmentCells(supabase, row.leadId, row.changes) : saveLeadCells(supabase, row.leadId, row.interviewId, row.changes))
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
      event: table.event,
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
    revalidatePath("/staff/enrollments")
  }
  return { ok: true, rows: answer }
}
