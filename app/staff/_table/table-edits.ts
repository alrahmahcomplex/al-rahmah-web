import type { CellGetter, Draft, DraftChange, RowDrafts, SaveCheckChange, SaveCheckRow, TableEditing } from "@/components/kit"
import type { CellValue } from "@/lib/table-board"

// Edit mode on a table page (#799, #820), the part every page shares: what a
// page gives it, and what a save's answer does to the changes waiting. Pure,
// so it is tested alone. The hook is use-table-edits.tsx; the Save bar, the
// Save check and the questions are table-edit-mode.tsx.

/** One row's changes as they are saved: each changed column's value before and now, without the cells the last save refused. */
export type EditedRow<Row> = { row: Row; changes: RowDrafts }

/** What a save did with one changed cell. */
export type CellAnswer =
  | "saved"
  /** A moment's failure: the change stays, to save again. */
  | "left"
  /** Refused, with why; it stays red until it is changed again. `partner`: refused for a cell saved or judged with it, so changing that one sends it again. */
  | { why: string; partner?: true }

/** What a save did with one row, by the row's `id`. */
export type RowAnswer =
  | { id: string; status: "done"; cells: Readonly<Record<string, CellAnswer>> }
  /** Refused whole, with why, under each of its changed cells. */
  | { id: string; status: "refused"; why: string }
  /** Deleted, or out of the person's sight: the row leaves the list with its changes, and the toast says `say`. */
  | { id: string; status: "gone"; say: string }
  /** Not reached: its changes stay, to save again. */
  | { id: string; status: "not_tried" }

/** A page's save answers row by row, or says why nothing was saved. */
export type SaveAnswer = { ok: true; rows: readonly RowAnswer[] } | { ok: false; reason: NotSaved }
export type NotSaved = "not_read" | "forbidden" | "signed_out" | "unavailable"

/** What else a change does, and whether it needs a reason, for the Save check. */
export type ChangeNote = Pick<SaveCheckChange, "warn" | "needsReason">

/** What a table page gives edit mode. A column says itself whether the person may change it (`editable`, `lockWhy`, `blockedWhy`). */
export type TableEditRules<Row> = {
  /** What is wrong with a cell of a changed row now, or null. */
  check?: TableEditing<Row>["check"]
  /**
   * The other changes one brings. `held` gives what a cell of the row held
   * until now: its change, refused or not, with the value saved when it was
   * made; or the saved value twice.
   */
  afterEdit?: (row: Row, key: string, to: CellValue, get: CellGetter, held: (key: string) => Draft) => DraftChange[]
  /** The columns that save or are judged together, such as a result with its date and score: changing one sends again those refused as its `partner`. */
  together?: readonly string[]
  /** The row in the Save check: its name, and a quiet note after it. */
  named: (row: Row) => Pick<SaveCheckRow, "name" | "note">
  /** Read as Save is pressed, before the check opens: gives what each change's line adds, or null when it found a cell that `check` now calls wrong, so the check stays shut. It must not throw. */
  beforeCheck?: (rows: readonly EditedRow<Row>[]) => Promise<((edited: EditedRow<Row>, key: string) => ChangeNote) | null>
  /** The save. `reason` is what the Save check's box holds, or null when no change needed one. */
  save: (rows: readonly EditedRow<Row>[], reason: string | null) => Promise<SaveAnswer>
  /** The fewest and most characters a reason takes. */
  reason?: { min?: number; max?: number }
}

/** A cell the last save refused. */
export type Refusal = { why: string; partner?: true }
export type Refused = Readonly<Record<string, Readonly<Record<string, Refusal>>>>

/** What a save's answer does, once the page has read its rows again. */
export type Landed = {
  /** The saved cells, whose changes go. */
  drop: { id: string; key: string }[]
  /** The rows that left the list, whose changes go. */
  gone: string[]
  refused: Refused
  /** How many changes wait to be saved again. */
  left: number
  toast: string
  tone: "info" | "good"
}

const changes = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`

/** The toast after a save: "3 changes saved." or "2 changes saved. 1 refused.", and how many are left to save again (time ran out, or a save failed for a moment). */
export function savedText({ saved, refused, left }: { saved: number; refused: number; left: number }): string {
  return `${changes(saved)} saved.${refused ? ` ${refused} refused.` : ""}${left ? ` ${left} left to save.` : ""}`
}

export const discardTitle = (n: number) => `Discard ${changes(n)}?`
export const leaveTitle = (n: number) => `Save your ${changes(n)}?`

/** Why nothing was saved. `lost`: no answer came back, so it may have been. */
export const NOT_SAVED: Record<NotSaved | "lost", string> = {
  not_read: "Some details could not be read. Reload the page and try again.",
  forbidden: "Your role can’t make these changes.",
  signed_out: "Your sign-in ran out. Sign in again, then save. Your changes are kept.",
  unavailable: "The changes could not be saved. Your changes are kept. Try again in a moment.",
  lost: "The changes could not be confirmed. Your changes are kept. Check your connection and save again.",
}

/** Reads a save's answer against what was sent. A row or a cell it doesn't speak of is left, to save again. */
export function landSave<Row extends { id: string }>(sent: readonly EditedRow<Row>[], answers: readonly RowAnswer[]): Landed {
  let saved = 0
  let refusedNow = 0
  let left = 0
  const drop: Landed["drop"] = []
  const gone: string[] = []
  const say: string[] = []
  const refused: Record<string, Record<string, Refusal>> = {}
  for (const { row, changes: sentCells } of sent) {
    const { id } = row
    const keys = Object.keys(sentCells)
    const answer = answers.find((each) => each.id === id)
    if (!answer || answer.status === "not_tried") left += keys.length
    else if (answer.status === "gone") {
      refusedNow += keys.length
      gone.push(id)
      if (!say.includes(answer.say)) say.push(answer.say)
    } else {
      for (const key of keys) {
        const cell: CellAnswer = answer.status === "refused" ? { why: answer.why } : (answer.cells[key] ?? "left")
        if (cell === "saved") {
          drop.push({ id, key })
          saved += 1
        } else if (cell === "left") left += 1
        else {
          ;(refused[id] ??= {})[key] = cell
          refusedNow += 1
        }
      }
    }
  }
  return { drop, gone, refused, left, toast: [savedText({ saved, refused: refusedNow, left }), ...say].join(" "), tone: refusedNow || left ? "info" : "good" }
}
