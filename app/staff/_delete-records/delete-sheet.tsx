"use client"

import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react"

import { Button, Field, FieldError, FieldGroup, FieldHint, FieldLegend, type KeyValueItem, KeyValueList, Note, SectionTitle, Sheet, SkeletonBlock, TextArea, toast } from "@/components/kit"
import { orLost } from "@/lib/save"
import { DELETE_REASON_MAX, type DeleteError, type DeleteItem, type DeleteKind, type DeletePreview } from "@/lib/services/record-delete"

import { deleteRecordAction, readDeletePreview } from "./actions"
import type { DeleteOutcome, PreviewOutcome } from "./outcome"
import {
  alreadyDeletedToast,
  AUDIT_NOTE,
  BLOCKED_HINT,
  blockedTitle,
  confirmLabel,
  confirmMatches,
  DELETE_HINT,
  deletedToast,
  deleteTitle,
  nameMismatch,
  recordTitle,
  REASON_HINT,
  REASON_MISSING,
  REASON_PLACEHOLDER,
  refusalMessage,
  sheetWords,
  usedByRows,
  type DeleteRow,
} from "./words"
import "./delete-records.css"

// The delete sheet (#648, prototype FEW1HMECDosyQwSExZUNBr v6), the same for
// every kind: it reads the database's dry run, then asks for a reason and the
// typed name or code. Mistakes show only when Delete for good is pressed.
// Refusals show in the sheet; a record someone else deleted first closes it.

export type DeleteTarget = {
  kind: DeleteKind
  id: string
  // The name, code or year as the page shows it, for the title until the preview arrives.
  name: string
}

// Where the page goes once the record is gone: a page's address, or null to
// stay and reload (lists).
export type AfterDelete = string | null

const LOST: DeleteOutcome = { status: "refused", error: "unavailable" }

type Phase =
  | { at: "loading" }
  | { at: "ready"; preview: DeletePreview }
  | { at: "blocked"; usedBy: DeleteItem[] }
  // The preview itself was refused.
  | { at: "refused"; error: DeleteError }

type SheetParts = {
  title: string
  hint?: string
  children: ReactNode
  foot: ReactNode
  onOpenChange: (open: boolean) => void
  // The delete is on its way: nothing closes the sheet.
  busy: boolean
}

// The delete view's parts, for a sheet of its own or for one that swaps to it
// in place (the Promo code sheet). `active` starts the dry run; `onClose`
// leaves the delete view (Cancel); `onDone` closes the sheet once the record
// is gone, and defaults to `onClose`.
export function useDeleteView({
  target,
  active,
  after,
  onClose,
  onDone,
}: {
  target: DeleteTarget
  active: boolean
  after: AfterDelete
  onClose: () => void
  onDone?: () => void
}): SheetParts {
  const router = useRouter()
  const ids = useId()
  const [phase, setPhase] = useState<Phase>({ at: "loading" })
  const [reason, setReason] = useState("")
  const [typed, setTyped] = useState("")
  const [reasonWrong, setReasonWrong] = useState(false)
  const [nameWrong, setNameWrong] = useState(false)
  const [failure, setFailure] = useState<DeleteError | null>(null)
  const [pending, startTransition] = useTransition()
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const bodyTopRef = useRef<HTMLDivElement>(null)

  const name = phase.at === "ready" ? phase.preview.name : target.name
  const confirmText = phase.at === "ready" ? phase.preview.confirmText : target.name

  function leave(toastText: string) {
    toast(toastText, { tone: "good" })
    ;(onDone ?? onClose)()
    if (after) router.replace(after)
    else router.refresh()
  }

  // Each time the view opens it starts afresh.
  const [wasActive, setWasActive] = useState(false)
  if (active !== wasActive) {
    setWasActive(active)
    if (active) {
      setPhase({ at: "loading" })
      setReason("")
      setTyped("")
      setReasonWrong(false)
      setNameWrong(false)
      setFailure(null)
    }
  }

  useEffect(() => {
    if (!active) return
    let current = true
    readDeletePreview(target.kind, target.id)
      .catch((): PreviewOutcome => ({ status: "refused", error: "unavailable" }))
      .then((outcome) => {
        if (!current) return
        if (outcome.status === "gone") return leave(alreadyDeletedToast(target.kind, target.name))
        if (outcome.status === "refused") return setPhase({ at: "refused", error: outcome.error })
        setPhase(outcome.preview.blocked ? { at: "blocked", usedBy: outcome.preview.usedBy } : { at: "ready", preview: outcome.preview })
      })
    return () => {
      current = false
    }
    // Read afresh each time the view opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, target.kind, target.id])

  function close() {
    if (!pending) onClose()
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (phase.at !== "ready" || pending) return
    const missingReason = reason.trim() === ""
    const wrongName = !confirmMatches(typed, confirmText)
    setReasonWrong(missingReason)
    setNameWrong(wrongName)
    setFailure(null)
    if (missingReason) return reasonRef.current?.focus()
    if (wrongName) return nameRef.current?.focus()
    startTransition(async () => {
      const outcome: DeleteOutcome = await orLost(() => deleteRecordAction(target.kind, target.id, reason, typed), LOST)
      if (outcome.status === "deleted") return leave(deletedToast(target.kind, name))
      if (outcome.status === "gone") return leave(alreadyDeletedToast(target.kind, name))
      if (outcome.status === "blocked") return setPhase({ at: "blocked", usedBy: outcome.usedBy })
      if (outcome.error === "reason_required" || outcome.error === "reason_too_long") {
        setReasonWrong(true)
        return reasonRef.current?.focus()
      }
      if (outcome.error === "confirm_mismatch") {
        setNameWrong(true)
        return nameRef.current?.focus()
      }
      setFailure(outcome.error)
      bodyTopRef.current?.scrollIntoView({ block: "nearest" })
    })
  }

  const onOpenChange = (open: boolean) => {
    if (!open) close()
  }
  const closeOnly = (
    <Button variant="ghost" size="wide" onClick={close}>
      Close
    </Button>
  )

  if (phase.at === "blocked") {
    return {
      title: blockedTitle(name),
      hint: BLOCKED_HINT,
      onOpenChange,
      busy: false,
      foot: closeOnly,
      children: (
        <div>
          <SectionTitle>Used by</SectionTitle>
          <RowList rows={usedByRows(phase.usedBy)} />
        </div>
      ),
    }
  }

  const title = deleteTitle(target.kind, name)
  if (phase.at === "loading" || phase.at === "refused") {
    return {
      title,
      hint: DELETE_HINT,
      onOpenChange,
      busy: false,
      foot: closeOnly,
      children:
        phase.at === "loading" ? (
          <div className="drs-wait" aria-busy="true">
            <SkeletonBlock width="80%" height={14} />
            <SkeletonBlock height={120} shape="card" />
            <SkeletonBlock height={44} shape="pill" />
          </div>
        ) : (
          <Note tone="bad" role="alert">
            {refusalMessage(target.kind, name, phase.error)}
          </Note>
        ),
    }
  }

  const words = sheetWords(phase.preview)
  const message = failure ? refusalMessage(target.kind, name, failure) : null
  const formId = `${ids}-form`
  return {
    title,
    hint: DELETE_HINT,
    onOpenChange,
    busy: pending,
    foot: (
      <>
        <Button type="submit" form={formId} variant="bad" size="wide" pending={pending}>
          {pending ? "Deleting…" : "Delete for good"}
        </Button>
        <Button variant="ghost" size="wide" onClick={close} aria-disabled={pending || undefined}>
          Cancel
        </Button>
      </>
    ),
    children: (
      <form id={formId} className="drs-form" onSubmit={submit} noValidate>
        <div ref={bodyTopRef} />
        {message && (
          <Note tone="bad" role="alert">
            {message}
          </Note>
        )}
        <p className="drs-id kit-num">{words.identity}</p>
        {words.gentler && <Note role="note">{words.gentler}</Note>}
        <div>
          <SectionTitle>What is deleted</SectionTitle>
          <RowList rows={words.rows} />
        </div>
        <Note role="note">{AUDIT_NOTE}</Note>
        <FieldGroup>
          <FieldLegend as="label" htmlFor={`${ids}-why`}>
            Reason
          </FieldLegend>
          <TextArea
            ref={reasonRef}
            id={`${ids}-why`}
            value={reason}
            maxLength={DELETE_REASON_MAX}
            placeholder={REASON_PLACEHOLDER}
            disabled={pending}
            invalid={reasonWrong}
            aria-describedby={`${ids}-why-err ${ids}-why-hint`}
            onChange={(event) => {
              setReason(event.target.value)
              if (reasonWrong && event.target.value.trim() !== "") setReasonWrong(false)
            }}
          />
          <FieldError id={`${ids}-why-err`} alignStart message={reasonWrong ? REASON_MISSING : undefined} />
          <FieldHint id={`${ids}-why-hint`}>
            {REASON_HINT}
          </FieldHint>
        </FieldGroup>
        <FieldGroup>
          <FieldLegend as="label" htmlFor={`${ids}-name`}>
            {confirmLabel(target.kind, confirmText)}
          </FieldLegend>
          <Field
            ref={nameRef}
            id={`${ids}-name`}
            size="compact"
            alignStart
            className="drs-caps"
            value={typed}
            placeholder={confirmText}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            disabled={pending}
            invalid={nameWrong}
            aria-describedby={`${ids}-name-err`}
            onChange={(event) => {
              setTyped(event.target.value)
              if (nameWrong && confirmMatches(event.target.value, confirmText)) setNameWrong(false)
            }}
          />
          <FieldError id={`${ids}-name-err`} alignStart message={nameWrong ? nameMismatch(confirmText) : undefined} />
        </FieldGroup>
      </form>
    ),
  }
}

function RowList({ rows }: { rows: DeleteRow[] }) {
  const items: KeyValueItem[] = rows.map((row) => ({
    key: row.label,
    value: row.value,
    reason: row.note ? <span className={row.note.bad ? "drs-bad" : undefined}>{row.note.text}</span> : undefined,
    // Every row keeps the ruled list's third column.
    action: null,
  }))
  return <KeyValueList items={items} className="drs-list" />
}

// The delete sheet on its own, opened by the page (a More menu item).
export function DeleteRecordSheet({
  target,
  open,
  onOpenChange,
  after,
}: {
  target: DeleteTarget
  open: boolean
  onOpenChange: (open: boolean) => void
  after: AfterDelete
}) {
  const view = useDeleteView({ target, active: open, after, onClose: () => onOpenChange(false) })
  return (
    <Sheet open={open} onOpenChange={view.onOpenChange} placement="centre" title={view.title} hint={view.hint} closeLabel="Close" foot={view.foot}>
      {view.children}
    </Sheet>
  )
}

// Delete beside a record's other actions, with its sheet.
export function DeleteRecordButton({
  target,
  after,
  size = "small",
}: {
  target: DeleteTarget
  after: AfterDelete
  size?: "small" | "default"
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="bad" size={size} icon="trash" onClick={() => setOpen(true)} aria-label={`Delete ${recordTitle(target.kind, target.name)}`}>
        Delete
      </Button>
      <DeleteRecordSheet target={target} open={open} onOpenChange={setOpen} after={after} />
    </>
  )
}
