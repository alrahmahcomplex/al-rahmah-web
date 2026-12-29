import type { CellGetter, Draft, DraftChange, RowDrafts } from "@/components/kit"
import { formatAgentCode } from "@/components/guided-form/typing"
import { normalizeAgentCode, normalizeAgentPhone } from "@/lib/agent-import"
import { followingCode } from "@/lib/agent-registration"
import { spacedPhone, tzs } from "@/lib/format"
import type { AgentCellChange, AgentCellField, AgentCellOutcome } from "@/lib/services/agent-cells"
import type { CellValue } from "@/lib/table-board"

import { staleText } from "../_table/changed-cell"
import type { ChangeNote, RowAnswer } from "../_table/table-edits"
import type { AgentRow } from "./board"
import { AMOUNT_HINT, discountRefusal, IMPACT_LOST, impactSummary, parseAmount } from "./discount-outcome"
import { codeLine } from "./edit-draft"
import { CODE_ON_STUDENTS, EDIT_FIELD_HINTS, editRefusal, MOBILE_MOVES } from "./outcome"

// The Marketing Agents table's edit rules and words (#822), the page's own:
// what a cell takes, what a change brings, what the Save check adds and why a
// save refused a cell. The words are Edit agent's and the discount sheet's.
// Pure, so it is tested alone. The database judges every save again
// (save_agent_cells).

/** The database's field of each column that can be changed. */
export const CELL_FIELDS = { agent: "full_name", mobile: "phone", code: "code", discount: "discount" } as const satisfies Record<string, AgentCellField>
export type EditKey = keyof typeof CELL_FIELDS
export const isEditKey = (key: string): key is EditKey => key in CELL_FIELDS

/** The code follows the name, so the two save together or not at all, as Edit agent saves them. */
export const TOGETHER: readonly EditKey[] = ["agent", "code"]
const LABELS: Record<EditKey, string> = { agent: "Agent", mobile: "Mobile", code: "Code", discount: "Discount" }

const NONE = "No mobile"
const RETIRED = editRefusal({ kind: "retired" }).message

// ---------- what is typed ----------

/** A mobile as the table shows it; anything that isn't one stays as typed, for `checkCell` to say so. */
export function parseMobile(typed: string): string | null {
  const phone = normalizeAgentPhone(typed)
  return phone ? spacedPhone(phone) : typed.trim() || null
}

export const parseCode = (typed: string): string | null => normalizeAgentCode(typed) ?? (formatAgentCode(typed) || null)

/** "12,000" and "12 000" are 12000; anything that isn't a number stays as typed. */
export function parseDiscount(typed: string): CellValue {
  const text = typed.replace(/[\s,]/g, "")
  return /^\d{1,9}$/.test(text) ? Number(text) : typed.trim() || null
}

/** What is wrong with a changed row's cell, in the words of the box it has today, or null. */
export function checkCell(row: AgentRow, key: string, get: CellGetter): string | null {
  const value = get(key)
  const text = value === null ? "" : String(value)
  switch (key) {
    case "agent": {
      const length = Array.from(text).length
      return value === row.fullName || (length >= 2 && length <= 100) ? null : EDIT_FIELD_HINTS.full_name
    }
    case "mobile":
      // An agent an import made without a mobile may stay without one; anyone else keeps one.
      return text === (row.phone ? spacedPhone(row.phone) : "") || normalizeAgentPhone(text) ? null : EDIT_FIELD_HINTS.phone
    case "code":
      return value === row.code || normalizeAgentCode(text) ? null : EDIT_FIELD_HINTS.code
    case "discount":
      return value === row.discount || parseAmount(text) !== null ? null : AMOUNT_HINT
    default:
      return null
  }
}

/** Why this row's cell can't be changed now, or null: a retired agent, or a code applicants carry. */
export function blockedWhy(key: string, row: AgentRow): string | null {
  if (row.retired) return RETIRED
  return key === "code" && row.leadCount > 0 ? CODE_ON_STUDENTS : null
}

// The code a name gives: the record's own for its own name or none, or the new initials with the same number.
const codeFor = (row: Pick<AgentRow, "fullName" | "code">, fullName: string) => (fullName === row.fullName ? row.code : followingCode(row.code, fullName))

/**
 * The code follows a corrected name, as in Edit agent, unless applicants
 * carry it or someone typed one; undoing or emptying the name undoes it. A code
 * that isn't the one the name held until now gives was typed. Both are read
 * from the record they were changed on, which a colleague may have changed since.
 */
export function afterEdit(row: AgentRow, key: string, to: CellValue, get: CellGetter, held: (key: string) => Draft): DraftChange[] {
  if (key !== "agent" || row.leadCount > 0) return []
  const [name, code] = [held("agent"), held("code")]
  const followed = codeFor({ fullName: String(name.from ?? ""), code: String(code.from ?? "") }, String(name.to ?? ""))
  return code.to === followed ? [{ id: row.id, key: "code", from: row.code, to: codeFor(row, String(to ?? "")) }] : []
}

// ---------- the Save check ----------

/** What is read for the Save check: whose sign-in a new mobile moves (null when unread), and how many unpaid fees each new discount changes (left out when unread). */
export type AgentCheckRead = { movesSignIn: ReadonlySet<string> | null; fees: ReadonlyMap<string, number> }

/** What else a change does, on its orange line, and whether it needs the reason. */
export function changeNote(row: AgentRow, key: string, changes: RowDrafts, { movesSignIn, fees }: AgentCheckRead): ChangeNote {
  if (key === "mobile") {
    // Unread: said to anyone who has joined, since their sign-in may be this number.
    const moves = movesSignIn ? movesSignIn.has(row.id) : row.joined
    return moves ? { warn: MOBILE_MOVES } : {}
  }
  if (key === "code") {
    const code = String(changes.code.to ?? "")
    const name = changes.agent?.to
    const follows = typeof name === "string" && code === codeFor(row, name)
    return { warn: codeLine({ code, codeTyped: !follows }, row) ?? undefined }
  }
  if (key === "discount") {
    const count = fees.get(row.id)
    return { needsReason: true, warn: count === undefined ? IMPACT_LOST : count > 0 ? `${impactSummary(count)}.` : undefined }
  }
  return {}
}

// ---------- the save ----------

/** A cell's value as the database holds it. A mobile it can't read goes as typed. */
function stored(key: EditKey, value: CellValue): string | number | null {
  if (key !== "mobile" || typeof value !== "string") return value
  return normalizeAgentPhone(value) ?? value
}

/** A row's changes as the database takes them. */
export function changesOf(drafts: RowDrafts): AgentCellChange[] {
  return Object.entries(drafts).flatMap(([key, { from, to }]) =>
    isEditKey(key) ? [{ field: CELL_FIELDS[key], from: stored(key, from), to: stored(key, to) } as AgentCellChange] : [],
  )
}

export type AgentSaveRow = { agentId: string; changes: AgentCellChange[] }

export type AgentRowOutcome =
  | { agentId: string; status: "done"; cells: AgentCellOutcome[] }
  // Refused whole: the agent can't be found, or the role can't save.
  | { agentId: string; status: "refused"; reason: "not_found" | "forbidden" }
  // The budget ran out before this agent, or the save failed for a moment.
  | { agentId: string; status: "not_tried" }

export type SaveAgentsOutcome = { ok: true; rows: AgentRowOutcome[] } | { ok: false; reason: "not_read" | "forbidden" | "signed_out" | "unavailable" }

const keyOf = (field: AgentCellField) => (Object.keys(CELL_FIELDS) as EditKey[]).find((key) => CELL_FIELDS[key] === field)!

/** A saved value as its cell says it. */
function shown(field: AgentCellField, value: unknown): string {
  if (field === "phone") return value ? spacedPhone(String(value)) : NONE
  if (field === "discount") return tzs(Number(value))
  return String(value ?? "").toUpperCase()
}

type RefusedCell = Extract<AgentCellOutcome, { outcome: "refused" }>

/** Why a save refused a cell, in red under it. `cells` are the agent's other answers, for a refusal shared with a partner. */
export function refusalText(cell: RefusedCell, cells: readonly AgentCellOutcome[], today?: string): string {
  switch (cell.code) {
    case "stale":
      return staleText({ changedBy: cell.changedBy, now: cell.now === undefined ? null : shown(cell.field, cell.now) }, today)
    case "retired":
      return RETIRED
    case "not_permitted":
      return cell.field === "discount" ? discountRefusal("forbidden") : editRefusal({ kind: "forbidden" }).message
    case "edit":
      return editRefusal(cell.error).message
    case "discount":
      return discountRefusal(cell.error)
    case "partner_refused": {
      const partner = cells.find((other) => other.field !== cell.field && other.outcome === "refused" && other.code !== "partner_refused" && (TOGETHER as readonly string[]).includes(keyOf(other.field)))
      return partner ? `Not saved. It saves together with ${LABELS[keyOf(partner.field)]}.` : "Not saved. Try again in a moment."
    }
    case "failed":
      return "Could not be saved. Try again in a moment."
  }
}

/** The save's answers as the table takes them: each cell under its column, each refusal in words. */
export function tableAnswers(rows: readonly AgentRowOutcome[]): RowAnswer[] {
  return rows.map((row): RowAnswer => {
    const id = row.agentId
    if (row.status === "not_tried") return { id, status: "not_tried" }
    if (row.status === "refused") {
      const { message } = editRefusal({ kind: row.reason === "forbidden" ? "forbidden" : "not-found" })
      return row.reason === "forbidden" ? { id, status: "refused", why: message } : { id, status: "gone", say: message }
    }
    const answerOf = (cell: AgentCellOutcome) => {
      if (cell.outcome === "saved") return "saved"
      // A moment's failure: the change stays to save again.
      if (cell.code === "failed") return "left"
      const why = refusalText(cell, row.cells)
      return cell.code === "partner_refused" ? { why, partner: true as const } : { why }
    }
    return { id, status: "done", cells: Object.fromEntries(row.cells.map((cell) => [keyOf(cell.field), answerOf(cell)])) }
  })
}
