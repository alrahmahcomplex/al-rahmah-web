"use client"

import { useState, useTransition } from "react"

import { Button, InsetBox, Note, StatusLine } from "@/components/kit"

import { registerInterview } from "./interview-actions"
import type { RegisterOutcome } from "./interview-outcome"

const LOST_REQUEST: RegisterOutcome = {
  status: "refused",
  message: "The registration could not be sent. Check your connection and try again.",
}

// Register for interview. Rendered for every lead the staff member could
// register, so the confirmation outlasts the refresh that replaces the button
// with the S/N. A lead reopened with Retake the interview is offered its one
// retaken interview.
export function RegisterInterview({
  leadId,
  canRegister,
  retake = false,
}: {
  leadId: string
  canRegister: boolean
  retake?: boolean
}) {
  const [outcome, setOutcome] = useState<RegisterOutcome | null>(null)
  const [pending, startTransition] = useTransition()

  function register() {
    setOutcome(null)
    startTransition(async () => {
      try {
        setOutcome(await registerInterview(leadId))
      } catch {
        setOutcome(LOST_REQUEST)
      }
    })
  }

  return (
    <>
      {canRegister && (
        <InsetBox>
          {retake ? (
            <p className="kit-text">
              This application was reopened to retake the interview. Registering the retaken interview gives it the next S/N
              for the enrollment year and its own fee, Not Paid. The earlier interview and its result stay on record.
            </p>
          ) : (
            <p className="kit-text">
              Not registered for interview yet. Registering puts the child on the interview list for their enrollment
              year and gives them the next S/N.
            </p>
          )}
          <div>
            <Button variant="ghost" size="small" onClick={register} pending={pending}>
              {pending ? "Registering…" : retake ? "Register retaken interview" : "Register for interview"}
            </Button>
          </div>
        </InsetBox>
      )}
      {outcome?.status === "registered" && (
        <StatusLine tone="good">
          {outcome.message}
        </StatusLine>
      )}
      {outcome?.status === "refused" && (
        <Note tone="bad" role="alert">{outcome.message}</Note>
      )}
    </>
  )
}
