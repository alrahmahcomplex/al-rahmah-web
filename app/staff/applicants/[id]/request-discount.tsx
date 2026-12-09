"use client"

import { useState, useTransition } from "react"

import { Button, ButtonRow, Note, useFreshOpen, useFreshState } from "@/components/kit"
import { DISCOUNT_TEXT_MAX, type DiscountKind } from "@/lib/services/discounts"

import { requestDiscountAction } from "./discount-actions"
import { discountLabel, NOTE_HINT } from "./discount-outcome"
import { Select, TextArea } from "./form-controls"
import { Field } from "./lead-editors"

const LOST_REQUEST = "The request could not be confirmed. Check your connection and press Request discount again; it won't be sent twice."

// Request discount on the discount panel. The form opens in place of the
// button and offers the kinds the lead doesn't hold yet. One id per opened
// form, so a Request retried after a lost response is sent once. Each
// opening starts afresh.
export function RequestDiscount({ leadId, kinds }: { leadId: string; kinds: readonly DiscountKind[] }) {
  const [open, setOpen] = useState(false)
  const fresh = useFreshOpen()
  const [requestId] = useFreshState(fresh.opening, () => crypto.randomUUID())
  const [kind, setKind] = useFreshState<DiscountKind | "">(fresh.opening, "")
  const [note, setNote] = useFreshState(fresh.opening, "")
  const [refusal, setRefusal] = useFreshState<string | null>(fresh.opening, null)
  const [pending, startTransition] = useTransition()

  function start() {
    fresh.start()
    setOpen(true)
  }

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRefusal(null)
    startTransition(async () => {
      try {
        const outcome = await requestDiscountAction(leadId, kind, note, requestId)
        if (outcome.status === "done") setOpen(false)
        else setRefusal(outcome.message)
      } catch {
        setRefusal(LOST_REQUEST)
      }
    })
  }

  if (!open) {
    return (
      <div>
        <Button variant="ghost" size="small" onClick={start}>
          Request discount
        </Button>
      </div>
    )
  }

  return (
    <form aria-label="Request discount" className="lr-form lr-inline" onSubmit={send}>
      {refusal && (
        <Note tone="bad" role="alert">
          {refusal}
        </Note>
      )}
      <Field label="Discount">
        {({ id }) => (
          <Select
            id={id}
            required
            value={kind}
            onValueChange={(value) => setKind(value as DiscountKind)}
            placeholder="Discount"
            options={kinds.map((choice) => ({ value: choice, label: discountLabel(choice) }))}
          />
        )}
      </Field>
      <Field label="Note for the Manager" hint={NOTE_HINT}>
        {({ id, describedBy }) => (
          <TextArea
            id={id}
            required
            placeholder="Note for the Manager"
            value={note}
            maxLength={DISCOUNT_TEXT_MAX}
            onChange={(event) => setNote(event.target.value)}
            aria-describedby={describedBy}
          />
        )}
      </Field>
      <ButtonRow>
        <Button type="submit" size="small" pending={pending}>
          {pending ? "Sending…" : "Request discount"}
        </Button>
        <Button variant="ghost" size="small" onClick={() => setOpen(false)} aria-disabled={pending || undefined}>
          Cancel
        </Button>
      </ButtonRow>
    </form>
  )
}
