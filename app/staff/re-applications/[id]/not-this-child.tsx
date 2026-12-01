"use client"

import { useId, useState, useTransition } from "react"

import { Button, FieldError } from "@/components/kit"

import "../re-applications.css"
import { notThisChildAction } from "./actions"
import type { NotThisChildOutcome } from "./not-this-child-outcome"

const LOST_REQUEST: NotThisChildOutcome = {
  status: "refused",
  message: "The new application could not be confirmed. Check your connection, reload the page and see whether it was made.",
}

// Not this child (#590), on a form matched to a current student by name.
// Once it lands the page refreshes, and the card names the new application.
export function NotThisChild({ reApplicationId }: { reApplicationId: string }) {
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const errorId = useId()

  function separate() {
    setRefusal(null)
    startTransition(async () => {
      let outcome: NotThisChildOutcome
      try {
        outcome = await notThisChildAction(reApplicationId)
      } catch {
        outcome = LOST_REQUEST
      }
      if (outcome.status === "refused") setRefusal(outcome.message)
    })
  }

  return (
    <div className="ra-act">
      <Button variant="ghost" size="small" onClick={separate} pending={pending} aria-describedby={refusal ? errorId : undefined}>
        Not this child
      </Button>
      {refusal && <FieldError id={errorId} message={refusal} alignStart />}
    </div>
  )
}
