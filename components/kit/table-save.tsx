"use client"

import { AlertDialog } from "@base-ui/react/alert-dialog"
import { Dialog } from "@base-ui/react/dialog"
import { useRef, useState, type CSSProperties, type ReactNode } from "react"

import { Icon } from "@/components/icons"

import { Button } from "./button"
import "./kit.css"
import "./standard-table.css"
import { TextArea } from "./text-area"
import { useKeyboardInset } from "./use-keyboard-inset"

// The standard table's saving parts (spec #794, prototype v10): the Save bar
// under the toolbar, the Save check that lists each change before it is saved,
// and the confirm pop-ups (Save your changes? Discard them?).

const changesWord = (n: number) => `${n} ${n === 1 ? "change" : "changes"}`

/**
 * The bar under the toolbar while changes wait (the look of the bar over
 * ticked rows, as a pill): how many cells changed, in red how many are wrong
 * or were refused, then Discard and Save changes. Save stays off while any
 * cell is wrong, or while every change waiting was refused: a refused cell
 * is saved again only once it is changed again.
 */
export function TableSaveBar({
  count,
  wrong = 0,
  refused = 0,
  onDiscard,
  onSave,
  saving = false,
  words = {
    changes: changesWord,
    wrong: (n) => `${n} ${n === 1 ? "cell" : "cells"} in red`,
    refused: (n) => `${n} refused`,
    discard: "Discard",
    save: "Save changes",
  },
}: {
  /** How many cells are changed. */
  count: number
  /** How many changed cells are wrong (not counting refused ones). */
  wrong?: number
  /** How many changes the last save refused. */
  refused?: number
  onDiscard: () => void
  onSave: () => void
  saving?: boolean
  words?: {
    changes: (n: number) => string
    wrong: (n: number) => string
    refused: (n: number) => string
    discard: string
    save: string
  }
}) {
  if (count === 0) return null
  const bad = wrong > 0 ? words.wrong(wrong) : refused > 0 ? words.refused(refused) : null
  return (
    <div className="kit-st-bar" role="region" aria-label="Changes not saved">
      <span className="kit-st-bar-n" aria-live="polite">
        <b>{words.changes(count)}</b>
        {bad && (
          <span className="kit-st-bar-bad">
            <Icon name="alert" size={16} />
            {bad}
          </span>
        )}
      </span>
      <span className="kit-st-bar-acts">
        <Button variant="ghost" size="small" onClick={onDiscard} disabled={saving}>
          {words.discard}
        </Button>
        <Button variant="go" size="small" onClick={onSave} disabled={wrong > 0 || refused >= count} pending={saving}>
          {words.save}
        </Button>
      </span>
    </div>
  )
}

export type SaveCheckChange = {
  /** The column's name, such as "Class". */
  label: string
  from: ReactNode
  to: ReactNode
  /** What else the change does, on an orange line under it ("The school fee changes from TZS … to TZS …"). */
  warn?: ReactNode
  /** This change can't be saved without a reason. The page decides, by the column and the new value; one such change brings the Reason box. */
  needsReason?: boolean
}

export type SaveCheckRow = {
  id: string
  /** The row's name, such as the student's. */
  name: string
  /** A quiet note after the name, such as "S/N 142". */
  note?: string
  changes: SaveCheckChange[]
}

// The room the dialog keeps above and below it: what takes less of the window than this, such as a scrollbar, covers nothing.
const DIALOG_MARGIN = 24

type SaveCheckProps = {
  open: boolean
  rows: readonly SaveCheckRow[]
  /** Given the reason, without spaces around it, or null when no change needs one. */
  onSave: (reason: string | null) => void
  onBack: () => void
  saving?: boolean
  /** The fewest characters the page's save takes as a reason, spaces around it not counted. */
  reasonMin?: number
  reasonMax?: number
  words?: {
    title: (n: number) => string
    save: (n: number) => string
    back: string
    reason: string
  }
}

/**
 * The Save check (prototype v10): each changed row under its name, each
 * change as its column's name, the value before, an arrow and the new value
 * in bold, with what else it does on an orange line. Save N changes and
 * Back to editing. When a change needs a reason (#816, prototype v36), one
 * Reason box sits under the list and Save stays off until it is written; the
 * page's save gets that reason for every change that needs one. The box is
 * empty each time the check opens. The dialog keeps clear of the on-screen
 * keyboard the box brings, and scrolls when what is left is too short for it.
 */
export function SaveCheck({
  open,
  rows,
  onSave,
  onBack,
  saving = false,
  reasonMin = 1,
  reasonMax = 500,
  words = {
    title: (n) => `Check your ${changesWord(n)}`,
    save: (n) => `Save ${changesWord(n)}`,
    back: "Back to editing",
    reason: "Reason",
  },
}: SaveCheckProps) {
  const title = useRef<HTMLHeadingElement>(null)
  const [typed, setTyped] = useState("")
  // Emptied at each opening, not by the closing: the dialog is still there while it fades out.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setTyped("")
  }
  const count = rows.reduce((n, row) => n + row.changes.length, 0)
  const asks = rows.some((row) => row.changes.some((change) => change.needsReason))
  const reason = typed.trim()
  // Only a check with a box to type in can have the on-screen keyboard over it.
  const inset = useKeyboardInset(open && asks)
  const keyboard = inset && inset.taken > DIALOG_MARGIN ? inset : null
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && !saving && onBack()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="kit-sheet-back" />
        <Dialog.Popup
          className="kit-st-dlg"
          data-wide=""
          data-asks={asks ? "" : undefined}
          data-keyboard={keyboard ? "" : undefined}
          style={keyboard ? ({ "--kit-kb": `${keyboard.cover}px`, "--kit-vvh": `${keyboard.height}px` } as CSSProperties) : undefined}
          initialFocus={title}
        >
          <div className="kit-st-check">
            <Dialog.Title ref={title} tabIndex={-1}>
              {words.title(count)}
            </Dialog.Title>
            <ul className="kit-st-ck-list">
              {rows.map((row) => (
                <li key={row.id} className="kit-st-ck-row">
                  <h3>
                    {row.name}
                    {row.note && <small>{row.note}</small>}
                  </h3>
                  <ul>
                    {row.changes.map((change, i) => (
                      <li key={i}>
                        <span className="kit-st-ck-ch">
                          <span className="kit-st-ck-c">{change.label}</span>
                          <span className="kit-st-ck-from">{change.from}</span>
                          <Icon name="right" size={16} />
                          <span className="sr-only">to</span>
                          <b>{change.to}</b>
                        </span>
                        {change.warn && (
                          <span className="kit-st-ck-warn">
                            <Icon name="alert" size={16} />
                            <span>{change.warn}</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            {asks && (
              <TextArea
                className="kit-st-ck-reason"
                rows={2}
                required
                maxLength={reasonMax}
                placeholder={words.reason}
                aria-label={words.reason}
                value={typed}
                readOnly={saving}
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
            <div className="kit-st-dlg-acts">
              <Button variant="go" onClick={() => open && onSave(asks ? reason : null)} disabled={asks && reason.length < reasonMin} pending={saving}>
                {words.save(count)}
              </Button>
              <Button variant="ghost" onClick={onBack} disabled={saving}>
                {words.back}
              </Button>
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/**
 * A confirm pop-up (prototype v10): the question in the title, then the
 * buttons, all centred; the card fits what it holds and is at least 320px
 * wide. No words under the title. The first action is the main one; Escape
 * does what the last does (Keep editing). `look="question"` is the smaller
 * one that asks before something is taken back: its title is a sentence, 17px
 * and at most 460px wide, its buttons are small, the first outlined red, and focus
 * starts on the last.
 */
export function ConfirmPopup({
  open,
  title,
  actions,
  onCancel,
  look,
  finalFocus,
}: {
  open: boolean
  title: string
  /** The buttons, main one first, the one that keeps things as they are last. */
  actions: readonly {
    label: string
    onClick: () => void
    variant?: "go" | "ghost" | "bad"
  }[]
  /** Escape: as the last action. */
  onCancel: () => void
  look?: "question"
  /** What takes focus as it closes; what had it before when left out. */
  finalFocus?: () => HTMLElement | null
}) {
  const last = useRef<HTMLButtonElement>(null)
  const question = look === "question"
  const usual = (i: number) => (i > 0 ? "ghost" : question ? "bad" : "go")
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="kit-sheet-back" />
        <AlertDialog.Popup className="kit-st-dlg" data-confirm={look ?? ""} initialFocus={question ? last : undefined} finalFocus={finalFocus}>
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <div className="kit-st-dlg-acts">
            {actions.map((action, i) => (
              <Button key={action.label} ref={i === actions.length - 1 ? last : undefined} variant={action.variant ?? usual(i)} size={question ? "small" : undefined} onClick={action.onClick}>
                {action.label}
              </Button>
            ))}
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
