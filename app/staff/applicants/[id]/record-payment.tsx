"use client"

import { useState, useTransition, type ReactNode } from "react"

import { Button, Note, Tag } from "@/components/kit"
import { formatDate } from "@/lib/school-calendar"
import {
  PAYMENT_TYPE_NAMES,
  PAYMENT_TYPES,
  type PaymentInput,
  type PaymentPreview,
  type RecordablePaymentType,
} from "@/lib/services/school-fee-payments"

import { formatShillings } from "../../fees/format"
import { visitDateToday } from "./actions"
import { DateField, Select } from "./form-controls"
import { Field, Input, Saved } from "./lead-editors"
import { previewSchoolFeePayment, recordSchoolFeePayment } from "./payment-actions"
import type { PaymentField, PaymentRefusal, PreviewOutcome, RecordPaymentOutcome, SeatNote, SeatReview, StreamAsk } from "./payment-outcome"
import { OpenStreamButton, RequestStreamButton } from "../../seats/stream-sheets"

const LOST_REQUEST: PaymentRefusal = {
  status: "refused",
  field: null,
  message: "The payment could not be confirmed. Check your connection and press Confirm payment again; it won't be recorded twice.",
}

// Typed amounts may carry thousands separators: 1,100,000.
function parseAmount(typed: string): number {
  const plain = typed.replace(/[,\s]/g, "")
  return plain === "" ? Number.NaN : Number(plain)
}

// Record payment on the School fee panel. The form opens in place of the
// button, its date starting at today in Tanzania as the server sees it.
// Review shows what the payment would do; nothing is recorded until Confirm.
// The confirmation outlasts the refresh that follows. `canWaive` offers Fee
// waived, for a lead with a granted Qualified orphan discount, and
// `canPayPreFormOne` the Pre-Form One fee, for a lead whose Pre-Form One tick
// applies. `note` shows on the form and its review: what the payment
// does while a Sibling request waits (#311). `beside` sits next to the
// button, such as Edit fee. `warning` shows on the form and its review too:
// a Conditional result whose agreement isn't marked signed.
export function RecordPayment({
  leadId,
  canWaive = false,
  canPayPreFormOne = false,
  note = null,
  warning = null,
  beside = null,
}: {
  leadId: string
  canWaive?: boolean
  canPayPreFormOne?: boolean
  note?: string | null
  warning?: string | null
  beside?: ReactNode
}) {
  const [today, setToday] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [seatNote, setSeatNote] = useState<SeatNote | null>(null)
  const [unopened, setUnopened] = useState(false)
  const [opening, startOpening] = useTransition()

  function open() {
    setSaved(null)
    setSeatNote(null)
    setUnopened(false)
    startOpening(async () => {
      try {
        setToday(await visitDateToday())
      } catch {
        setUnopened(true)
      }
    })
  }

  if (today) {
    return (
      <PaymentForm
        leadId={leadId}
        today={today}
        canWaive={canWaive}
        canPayPreFormOne={canPayPreFormOne}
        note={note}
        warning={warning}
        onDone={(message, seat) => {
          setToday(null)
          setSaved(seat ? null : message)
          setSeatNote(seat ?? null)
        }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="lr-acts">
        <Button variant="ghost" size="small" onClick={open} pending={opening}>
          {opening ? "Opening…" : "Record payment"}
        </Button>
        {beside}
      </div>
      {unopened && (
        <Note tone="bad" role="alert">
          The payment form could not open. Check your connection and try again.
        </Note>
      )}
      {saved && <Saved message={saved} />}
      {seatNote && (
        <Note tone={seatNote.tone} role="status">
          <span>
            <b>{seatNote.title}</b> {seatNote.text}
            {seatNote.stream && (
              <>
                {" "}
                <b>{seatNote.stream}</b>.
              </>
            )}
          </span>
        </Note>
      )}
    </div>
  )
}

function PaymentForm({
  leadId,
  today,
  canWaive,
  canPayPreFormOne,
  note,
  warning,
  onDone,
}: {
  leadId: string
  today: string
  canWaive: boolean
  canPayPreFormOne: boolean
  note: string | null
  warning: string | null
  onDone: (saved: string | null, seat?: SeatNote) => void
}) {
  const [type, setType] = useState<RecordablePaymentType | "">("")
  const waived = type === "fee_waived"
  const choices: readonly RecordablePaymentType[] = [
    ...PAYMENT_TYPES,
    ...(canWaive ? (["fee_waived"] as const) : []),
    ...(canPayPreFormOne ? (["pre_form_one_fee"] as const) : []),
  ]
  const [amount, setAmount] = useState("")
  const [paidOn, setPaidOn] = useState(today)
  // What Review answered, for the payment as it was typed then.
  // One id per reviewed payment, kept while the review shows, so a Confirm
  // retried after a lost response records it once.
  const [reviewed, setReviewed] = useState<{ input: PaymentInput; preview: PaymentPreview; seat: SeatReview | null; requestId: string } | null>(
    null,
  )
  const [refusal, setRefusal] = useState<PaymentRefusal | null>(null)
  const [pending, startTransition] = useTransition()
  const invalid = (field: PaymentField) => (refusal?.field === field ? true : undefined)

  function review() {
    setRefusal(null)
    // The browser asks for a type before submitting; an empty one reaches the
    // action as something it refuses.
    const input: PaymentInput = { type: type as RecordablePaymentType, amount: waived ? null : parseAmount(amount), paidOn }
    startTransition(async () => {
      let outcome: PreviewOutcome
      try {
        outcome = await previewSchoolFeePayment(leadId, input)
      } catch {
        outcome = { ...LOST_REQUEST, message: "The payment could not be checked. Check your connection and try again." }
      }
      // Set after the await inside a transition of its own, so the answer
      // and the end of `pending` show in one render (React 19).
      startTransition(() => {
        if (outcome.status === "preview") setReviewed({ input, preview: outcome.preview, seat: outcome.seat, requestId: crypto.randomUUID() })
        else setRefusal(outcome)
      })
    })
  }

  // The seats the review showed (#590): the database refuses the payment if they changed since.
  function confirm(input: PaymentInput, preview: PaymentPreview, requestId: string) {
    setRefusal(null)
    const expected = { case: preview.seat.case, loserLeadId: preview.seat.loser?.leadId ?? null }
    startTransition(async () => {
      let outcome: RecordPaymentOutcome
      try {
        outcome = await recordSchoolFeePayment(leadId, input, requestId, expected)
      } catch {
        // Kept on the review, so Confirm again sends the same request.
        startTransition(() => setRefusal(LOST_REQUEST))
        return
      }
      startTransition(() => {
        if (outcome.status === "recorded") onDone(outcome.message, outcome.seat)
        else {
          // Back to the form, so the Accountant can fix what was refused.
          setReviewed(null)
          setRefusal(outcome)
        }
      })
    })
  }

  const siblingNote = (
    <>
      {warning && <Note tone="wait">{warning}</Note>}
      {note && <Note>{note}</Note>}
    </>
  )
  const refusalAlert = refusal && (
    <>
      <Note tone="bad" role="alert">
        {refusal.message}
      </Note>
      {refusal.ask && (
        <div className="lr-acts">
          <AskForStream ask={refusal.ask} />
        </div>
      )}
    </>
  )
  // At 50 the Manager's new stream is the one orange button (#590).
  const asking = refusal?.ask !== undefined

  if (reviewed) {
    const { input, preview, seat, requestId } = reviewed
    return (
      <section aria-label="Review payment" className="lr-form lr-inline">
        {siblingNote}
        <p className="lr-text font-semibold">Check this payment before you confirm it. Once recorded, it can&apos;t be changed.</p>
        {refusalAlert}
        {seat && <Note tone="wait">{seat.note}</Note>}
        <dl className="kit-kv">
          <dt>Payment</dt>
          <dd>
            {input.amount === null ? PAYMENT_TYPE_NAMES[input.type] : `${PAYMENT_TYPE_NAMES[input.type]}, TZS ${formatShillings(input.amount)}`}
            <small>Paid {formatDate(input.paidOn)}</small>
          </dd>
          {input.type === "pre_form_one_fee" ? (
            <>
              <dt>Pre-Form One paid after</dt>
              <dd className="kit-num">
                TZS {formatShillings(preview.preFormOne.paidAfter)}
                <small>now TZS {formatShillings(preview.preFormOne.paid)}</small>
              </dd>
              {preview.preFormOne.balanceAfter !== null && (
                <>
                  <dt>Pre-Form One balance after</dt>
                  <dd className="kit-num">
                    TZS {formatShillings(preview.preFormOne.balanceAfter)}
                  </dd>
                </>
              )}
              <dt>School fee</dt>
              <dd>
                Unchanged
                <small>
                  Total paid TZS {formatShillings(preview.totalPaid)}, Seat priority {preview.priority ?? "none"}
                </small>
              </dd>
            </>
          ) : (
            <>
              <dt>Total paid after</dt>
              <dd className="kit-num">
                TZS {formatShillings(preview.totalPaidAfter)}
                <small>now TZS {formatShillings(preview.totalPaid)}</small>
              </dd>
              <dt>Balance after</dt>
              <dd className="kit-num">TZS {formatShillings(preview.balanceAfter)}</dd>
              <dt>Seat priority after</dt>
              <dd>
                {preview.priorityAfter ?? "None"}
                <small>
                  {preview.priorityAfter === preview.priority ? "unchanged" : `now ${preview.priority ?? "none"}`}
                </small>
              </dd>
              {seat?.over && (
                <>
                  <dt>Stream after</dt>
                  <dd>
                    {seat.over.stream} {seat.over.overBy > 0 && <Tag tone="bad">Over by {seat.over.overBy}</Tag>}
                    <small>{seat.over.line}</small>
                  </dd>
                </>
              )}
              {seat?.seat && (
                <>
                  <dt>Seat</dt>
                  <dd>{seat.seat}</dd>
                </>
              )}
            </>
          )}
        </dl>
        <div className="lr-acts">
          <Button size="small" onClick={() => confirm(input, preview, requestId)} pending={pending}>
            {pending ? "Recording…" : "Confirm payment"}
          </Button>
          <Button variant="ghost" size="small" onClick={() => setReviewed(null)} aria-disabled={pending || undefined}>
            Change
          </Button>
        </div>
        {seat?.ask && (
          <RequestStreamButton
            target={{ leadId: seat.ask.leadId }}
            className={seat.ask.className}
            need={seat.ask.need}
            alreadySent={seat.ask.alreadySent}
            variant="link"
            label="Ask the Manager to open a new stream instead"
          />
        )}
      </section>
    )
  }

  return (
    <form
      aria-label="Record payment"
      className="lr-form lr-inline"
      onSubmit={(event) => {
        event.preventDefault()
        review()
      }}
    >
      {siblingNote}
      {refusalAlert}
      <Field label="Payment type">
        {({ id }) => (
          <Select
            id={id}
            required
            value={type}
            onValueChange={(value) => setType(value as RecordablePaymentType)}
            aria-invalid={invalid("type")}
            placeholder="Payment type"
            options={choices.map((choice) => ({ value: choice, label: PAYMENT_TYPE_NAMES[choice] }))}
          />
        )}
      </Field>
      {waived ? (
        <p className="lr-quiet">
          Fee waived has no amount. The Qualified orphan discount covers the whole School fee, and recording it makes the applicant Full.
        </p>
      ) : (
        <Field label="Amount (TZS)" hint="Whole shillings, above zero.">
          {({ id, describedBy }) => (
            <Input
              id={id}
              inputMode="numeric"
              unit="TZS"
              required
              autoComplete="off"
              placeholder="Amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              aria-describedby={describedBy}
              aria-invalid={invalid("amount")}
            />
          )}
        </Field>
      )}
      <Field label="Payment date" hint="The day the family paid: today or earlier." named>
        {({ id, describedBy }) => (
          <DateField
            id={id}
            label="Paid on"
            required
            max={today}
            value={paidOn}
            onChange={setPaidOn}
            aria-describedby={describedBy}
            aria-invalid={invalid("paid_on")}
          />
        )}
      </Field>
      <div className="lr-acts">
        <Button type="submit" variant={asking ? "ghost" : undefined} size="small" pending={pending}>
          {pending ? "Checking…" : "Review payment"}
        </Button>
        <Button variant="ghost" size="small" onClick={() => onDone(null)} aria-disabled={pending || undefined}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** The Manager's new stream after a refusal at 50 (#590): the request, or for the Manager, Open a new stream. */
function AskForStream({ ask }: { ask: StreamAsk }) {
  if (ask.kind === "open") {
    return (
      <OpenStreamButton
        year={ask.year}
        className={ask.className}
        streams={ask.streams}
        need={ask.need}
        label={`Open a new ${ask.className} stream`}
        variant="go"
        forChild={{ leadId: ask.leadId, studentName: ask.studentName }}
      />
    )
  }
  return (
    <RequestStreamButton
      target={{ leadId: ask.leadId }}
      className={ask.className}
      need={ask.need}
      alreadySent={ask.alreadySent}
      icon="plus"
      label="Ask the Manager for a new stream"
    />
  )
}
