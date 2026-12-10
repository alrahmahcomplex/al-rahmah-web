"use client"

import { useRouter } from "next/navigation"
import { useId, useState, useTransition } from "react"

import { Button, FieldGroup, FieldHint, FieldStack, Note, StatusLine, TextArea } from "@/components/kit"
import { orLost } from "@/lib/save"
import { REOPENING_REASON_MAX, type ReopeningSource } from "@/lib/services/reopening-requests"

import { raiseReopeningAction } from "../reopening-actions"
import type { RaiseOutcome } from "../reopening-outcome"

const LOST_REQUEST: RaiseOutcome = {
  status: "refused",
  message: "The request could not be confirmed. Check your connection, then open the application to see whether it was sent.",
}

// The Reopening request form: why the family is back, required. A request
// that lands goes back to the lead, where it shows as Pending.
export function RequestReopeningForm({ leadId, source }: { leadId: string; source: ReopeningSource }) {
  const router = useRouter()
  const [reason, setReason] = useState("")
  const [missing, setMissing] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const reasonId = useId()
  const hintId = useId()
  const errorId = useId()

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (reason.trim() === "") return setMissing(true)
    setMissing(false)
    setRefusal(null)
    startTransition(async () => {
      const outcome: RaiseOutcome = await orLost(() => raiseReopeningAction(leadId, reason, source), LOST_REQUEST)
      if (outcome.status === "refused") setRefusal(outcome.message)
      // Replace: the sent form is not a page to go back to, so the record's Back passes it.
      else router.replace(`/staff/applicants/${leadId}`)
    })
  }

  return (
    <FieldStack as="form" narrow onSubmit={send} noValidate>
      <FieldGroup>
        <label htmlFor={reasonId} className="sr-only">
          Why is the family back?
        </label>
        <TextArea
          id={reasonId}
          placeholder="Why is the family back?"
          value={reason}
          maxLength={REOPENING_REASON_MAX}
          rows={4}
          onChange={(event) => {
            setReason(event.target.value)
            setMissing(false)
          }}
          invalid={missing}
          aria-describedby={missing ? `${hintId} ${errorId}` : hintId}
        />
        <FieldHint id={hintId}>
          Required. A Manager reads this before deciding.
        </FieldHint>
        {missing && (
          <StatusLine id={errorId}>
            Write why the family is back.
          </StatusLine>
        )}
      </FieldGroup>
      {refusal && (
        <Note tone="bad" role="alert">
          {refusal}
        </Note>
      )}
      <div>
        <Button type="submit" pending={pending}>
          {pending ? "Sending…" : "Send request"}
        </Button>
      </div>
    </FieldStack>
  )
}
