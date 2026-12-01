"use client"

import { useId, useState, useTransition } from "react"

import { Button, ChipButtons, DateField, Note, Sheet, TextArea, toast } from "@/components/kit"
import { tanzaniaToday } from "@/lib/school-calendar"
import type { LostSeatRow, SeatCallKind } from "@/lib/services/seat-calls"

import { saveSeatCall } from "./seat-call-actions"
import { callChoices, callRefusal } from "./seat-call-words"
import "./record-call.css"

// Record the call (#590, prototype Seat Map Build 2 v3): a side sheet with
// what the parent said, a date for the date choices, one quiet note on what
// the choice does, and an optional note. Opened from a row on Follow-ups
// (a Ghost button) or from an orange seat's popover on the stream page (a
// text link).

export type CallTarget = {
  leadId: string
  kind: SeatCallKind
  studentName: string
  admissionNumber: string
  /** "FORM 1 C (Boys)" */
  stream: string
  /** "AMINA SAIDI MRISHO, +255 712 555 014", or "No parent on file" */
  parent: string
  /** A lost row's money and kind of child, which decide its choices. */
  lost?: Pick<LostSeatRow, "paid" | "currentStudent" | "year">
}

const NOTE_MAX = 500

function addDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Today in Tanzania, never earlier than the day the server rendered: a page left open past midnight offers the days the database accepts. */
export function callToday(rendered: string): string {
  const now = tanzaniaToday()
  return rendered > now ? rendered : now
}

/**
 * The id a save sends, kept until a save is answered "saved": a sheet closed
 * after an unanswered save and opened again sends the same id, so the call
 * is recorded once. Another child starts a new one (`forChild`).
 */
export function useCallRequest() {
  const [request, setRequest] = useState<{ leadId: string | null; id: string }>(() => ({ leadId: null, id: crypto.randomUUID() }))
  return {
    requestId: request.id,
    /** Call before the sheet opens for a child; a different child gets a new id. */
    forChild: (leadId: string) => setRequest((now) => (now.leadId === leadId ? now : { leadId, id: crypto.randomUUID() })),
    /** Call when a save is answered "saved". */
    saved: () => setRequest((now) => ({ leadId: now.leadId, id: crypto.randomUUID() })),
  }
}

/** A row's Ghost button and its sheet. */
export function RecordCall({ target, today }: { target: CallTarget; today: string }) {
  const [open, setOpen] = useState(false)
  // A fresh form each time the sheet opens.
  const [opening, setOpening] = useState(0)
  // One row, one child.
  const request = useCallRequest()

  function start() {
    setOpening((count) => count + 1)
    setOpen(true)
  }

  return (
    <>
      <Button variant="ghost" size="small" onClick={start}>
        Record the call
      </Button>
      <CallSheet
        key={opening}
        open={open}
        onClose={() => setOpen(false)}
        onSaved={request.saved}
        requestId={request.requestId}
        target={target}
        today={callToday(today)}
      />
    </>
  )
}

/**
 * The sheet alone, for a page that opens it from elsewhere (the stream page's
 * seat popover). Give it a new key each opening, and the id from
 * useCallRequest. It cannot be closed while a save is running.
 */
export function CallSheet({
  open,
  onClose,
  onSaved,
  requestId,
  target,
  today,
}: {
  open: boolean
  onClose: () => void
  onSaved: () => void
  requestId: string
  target: CallTarget
  today: string
}) {
  const formId = useId()
  const hintId = useId()
  const dateId = useId()
  const noteId = useId()
  const choices = callChoices(target.kind, target.lost)
  const [pick, setPick] = useState<string | null>(null)
  const [promisedOn, setPromisedOn] = useState("")
  const [note, setNote] = useState("")
  const [refusal, setRefusal] = useState<{ field: string | null; message: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const chosen = choices.find((choice) => choice.value === pick) ?? null

  function save() {
    // Enter in a field submits the form too; one save at a time.
    if (pending) return
    if (!chosen) return setRefusal({ field: "outcome", message: callRefusal("invalid", "outcome") })
    if (chosen.dated && !promisedOn) return setRefusal({ field: "promised_on", message: callRefusal("invalid", "promised_on") })
    setRefusal(null)
    startTransition(async () => {
      try {
        const outcome = await saveSeatCall({
          leadId: target.leadId,
          kind: target.kind,
          outcome: chosen.value,
          promisedOn: chosen.dated ? promisedOn : "",
          note,
          requestId,
        })
        if (outcome.status === "saved") {
          onSaved()
          onClose()
          toast("Call saved")
        } else setRefusal(outcome)
      } catch {
        setRefusal({ field: null, message: callRefusal("unavailable", null) })
      }
    })
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && !pending && onClose()}
      placement="side"
      title={target.studentName}
      hintId={hintId}
      hint={
        <>
          {target.admissionNumber} · {target.stream}
          <br />
          {target.parent}
        </>
      }
      closeLabel="Close"
      foot={
        <>
          <Button type="submit" form={formId} size="wide" pending={pending}>
            {pending ? "Saving…" : "Save the call"}
          </Button>
          <Button variant="ghost" size="wide" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="Record the call"
        className="fu-call"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        {refusal && (
          <Note tone="bad" role="alert">
            {refusal.message}
          </Note>
        )}
        <section className="fu-call-sec">
          <h3 className="kit-sec-title">What the parent said</h3>
          <ChipButtons
            label="What the parent said"
            options={choices.map((choice) => ({ value: choice.value, label: choice.label }))}
            value={pick}
            onChange={(value) => {
              setPick(value)
              setRefusal(null)
            }}
          />
        </section>
        {chosen?.dated && (
          <section className="fu-call-sec">
            <label htmlFor={dateId} className="fu-call-label">
              Pays by
            </label>
            <DateField
              id={dateId}
              required
              min={today}
              max={addDays(today, 365)}
              value={promisedOn}
              onChange={(day) => setPromisedOn(day)}
              aria-describedby={`${dateId}-hint`}
              invalid={refusal?.field === "promised_on" || undefined}
            />
            <p id={`${dateId}-hint`} className="fu-call-hint">
              Today or later.
            </p>
          </section>
        )}
        {chosen && <Note>{chosen.note}</Note>}
        <section className="fu-call-sec">
          <label htmlFor={noteId} className="fu-call-label">
            Note (optional)
          </label>
          <TextArea
            id={noteId}
            maxLength={NOTE_MAX}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            aria-invalid={refusal?.field === "note" ? true : undefined}
          />
        </section>
      </form>
    </Sheet>
  )
}
