"use client"

import { useId, useState, useTransition } from "react"

import { Button, DateField, Field, KeyValueList, Note, Sheet, TextArea, toast } from "@/components/kit"
import { formatDate, tanzaniaToday } from "@/lib/school-calendar"
import type { RefundInput, RefundPreview } from "@/lib/services/school-fee-refunds"

import { formatShillings } from "../../fees/format"
import { previewRefundAction, recordRefundAction } from "./refund-actions"
import {
  refundAmountHint,
  refundRefusal,
  refundRequest,
  type RecordRefundOutcome,
  type RefundField,
  type RefundPreviewOutcome,
  type RefundRefusal,
} from "./refund-outcome"
import "./refund.css"

// Record a refund (#590, prototype Seat Map Build 2 v3, "Lost seat and
// refund"): the step card's orange button and its side sheet. The form
// starts at what the family paid and today; Review shows what the refund
// does, and nothing is recorded until Confirm the refund.

const NOTE_MAX = 1000

// Typed amounts may carry thousands separators: 200,000.
function parseAmount(typed: string): number {
  const plain = typed.replace(/[,\s]/g, "")
  return plain === "" ? Number.NaN : Number(plain)
}

export type RefundChild = {
  leadId: string
  /** In capitals. */
  studentName: string
  /** "ADMSN-62215" */
  admissionNumber: string
  /** Net Total paid in TZS: the most the refund can be. */
  totalPaid: number
}

export function RecordRefund({ child, today }: { child: RefundChild; today: string }) {
  const [open, setOpen] = useState(false)
  // A fresh form each time the sheet opens.
  const [opening, setOpening] = useState(0)

  function start() {
    setOpening((count) => count + 1)
    setOpen(true)
  }

  // A page left open past midnight offers the day the database accepts.
  const now = tanzaniaToday()
  return (
    <>
      <Button onClick={start}>Record a refund</Button>
      <RefundSheet key={opening} open={open} onClose={() => setOpen(false)} child={child} today={today > now ? today : now} />
    </>
  )
}

function RefundSheet({ open, onClose, child, today }: { open: boolean; onClose: () => void; child: RefundChild; today: string }) {
  const formId = useId()
  const hintId = useId()
  const amountId = useId()
  const dateId = useId()
  const noteId = useId()
  const [amount, setAmount] = useState(formatShillings(child.totalPaid))
  const [refundedOn, setRefundedOn] = useState(today)
  const [note, setNote] = useState("")
  // What Review answered, for the refund as it was typed then.
  const [reviewed, setReviewed] = useState<{ input: RefundInput; preview: RefundPreview } | null>(null)
  // The id Confirm last sent and the details it sent it with, kept for as
  // long as the sheet is open (refundRequest).
  const [request, setRequest] = useState<{ key: string; id: string } | null>(null)
  const [refusal, setRefusal] = useState<RefundRefusal | null>(null)
  const [pending, startTransition] = useTransition()
  const invalid = (field: RefundField) => (refusal?.field === field ? true : undefined)

  function review() {
    if (pending) return
    setRefusal(null)
    const input: RefundInput = { amount: parseAmount(amount), refundedOn, note: note.trim() || null }
    startTransition(async () => {
      let outcome: RefundPreviewOutcome
      try {
        outcome = await previewRefundAction(child.leadId, { amount: input.amount, refundedOn: input.refundedOn })
      } catch {
        outcome = refundRefusal("unavailable", "checked")
      }
      // Set after the await inside a transition of its own, so the answer
      // and the end of `pending` show in one render (React 19).
      startTransition(() => {
        if (outcome.status === "preview") setReviewed({ input, preview: outcome.preview })
        else setRefusal(outcome)
      })
    })
  }

  function confirm(input: RefundInput) {
    if (pending) return
    setRefusal(null)
    const sent = refundRequest(request, input, () => crypto.randomUUID())
    setRequest(sent)
    startTransition(async () => {
      let outcome: RecordRefundOutcome
      try {
        outcome = await recordRefundAction(child.leadId, input, sent.id)
      } catch {
        outcome = refundRefusal("unavailable", "recorded")
      }
      if (outcome.status === "recorded") {
        onClose()
        toast("Refund recorded")
        return
      }
      const refused = outcome
      startTransition(() => {
        // A refund that may have been recorded stays on the review for
        // Confirm again; anything else goes back to the form to fix.
        if (!refused.retry) setReviewed(null)
        setRefusal(refused)
      })
    })
  }

  const alert = refusal && (
    <Note tone="bad" role="alert">
      {refusal.message}
    </Note>
  )

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && !pending && onClose()}
      placement="side"
      title="Record a refund"
      hintId={hintId}
      hint={`${child.studentName} · ${child.admissionNumber}`}
      closeLabel="Close"
      foot={
        reviewed ? (
          <>
            <Button size="wide" pending={pending} onClick={() => confirm(reviewed.input)}>
              {pending ? "Recording…" : "Confirm the refund"}
            </Button>
            <Button
              variant="ghost"
              size="wide"
              disabled={pending}
              onClick={() => {
                // The review's alert ("press Confirm the refund again") means nothing on the form.
                setRefusal(null)
                setReviewed(null)
              }}
            >
              Change
            </Button>
          </>
        ) : (
          <>
            <Button type="submit" form={formId} size="wide" pending={pending}>
              {pending ? "Checking…" : "Review the refund"}
            </Button>
            <Button variant="ghost" size="wide" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
          </>
        )
      }
    >
      {reviewed ? (
        <section aria-label="Review the refund" className="lr-refund">
          <p className="lr-strong">Check this refund before you confirm it. Once recorded, it can&apos;t be changed.</p>
          {alert}
          <KeyValueList
            items={[
              {
                key: "Refund",
                value: `TZS ${formatShillings(reviewed.preview.amount)}`,
                reason: `Paid back ${formatDate(reviewed.preview.refundedOn)}`,
                numeric: true,
              },
              {
                key: "Total paid after",
                value: `TZS ${formatShillings(reviewed.preview.totalPaidAfter)}`,
                reason: `now TZS ${formatShillings(reviewed.preview.totalPaid)}`,
                numeric: true,
              },
              {
                key: "Seat priority after",
                value: reviewed.preview.priorityAfter ?? "None",
                reason:
                  reviewed.preview.priorityAfter === reviewed.preview.priority ? "unchanged" : `now ${reviewed.preview.priority ?? "none"}`,
              },
              { key: "Application", value: "Declined", reason: "No seat available" },
            ]}
          />
        </section>
      ) : (
        <form
          id={formId}
          aria-label="Record a refund"
          className="lr-refund"
          onSubmit={(event) => {
            event.preventDefault()
            review()
          }}
        >
          {alert}
          <div className="lr-refund-sec">
            <label htmlFor={amountId} className="lr-refund-label">
              Amount (TZS)
            </label>
            <Field
              id={amountId}
              alignStart
              inputMode="numeric"
              required
              autoComplete="off"
              className="lr-refund-short"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-describedby={`${amountId}-hint`}
              invalid={invalid("amount")}
            />
            <p id={`${amountId}-hint`} className="lr-refund-hint">
              {refundAmountHint(child.totalPaid)}
            </p>
          </div>
          <div className="lr-refund-sec">
            <label htmlFor={dateId} className="lr-refund-label">
              Refund date
            </label>
            <DateField
              id={dateId}
              required
              max={today}
              className="lr-refund-short"
              value={refundedOn}
              onChange={(day) => setRefundedOn(day)}
              aria-describedby={`${dateId}-hint`}
              invalid={invalid("refunded_on")}
            />
            <p id={`${dateId}-hint`} className="lr-refund-hint">
              The day the family got the money: today or earlier.
            </p>
          </div>
          <div className="lr-refund-sec">
            <label htmlFor={noteId} className="lr-refund-label">
              Note (optional)
            </label>
            <TextArea
              id={noteId}
              maxLength={NOTE_MAX}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              invalid={invalid("note")}
            />
          </div>
          <Note>The application then closes: Declined, No seat available.</Note>
        </form>
      )}
    </Sheet>
  )
}
