"use client"

import { useState, useTransition } from "react"

import { Button, Sheet, StatusLine } from "@/components/kit"
import { orLost } from "@/lib/save"

import { withdrawReopeningAction } from "./reopening-actions"
import type { WithdrawOutcome } from "./reopening-outcome"

const LOST_REQUEST: WithdrawOutcome = {
  status: "refused",
  message: "The withdrawal could not be confirmed. Check your connection, reload the page and see whether it was saved.",
}

// Withdraw, on the requester's own Pending request. It asks first: a
// withdrawn request can't be brought back, only replaced by a new one. A
// withdrawal that lands refreshes the panel, which then lists the request as
// Withdrawn.
export function WithdrawReopening({ leadId, requestId }: { leadId: string; requestId: string }) {
  const [open, setOpen] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  // The sheet stays open, its Keep it dimmed, until the answer comes (#508 step 2).
  function withdraw() {
    setRefusal(null)
    startTransition(async () => {
      const outcome: WithdrawOutcome = await orLost(() => withdrawReopeningAction(leadId, requestId), LOST_REQUEST)
      setOpen(false)
      if (outcome.status === "refused") setRefusal(outcome.message)
    })
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button variant="ghost" size="small" onClick={() => setOpen(true)} pending={pending}>
        {pending ? "Withdrawing…" : "Withdraw"}
      </Button>
      {refusal && (
        <StatusLine>
          {refusal}
        </StatusLine>
      )}

      <Sheet
        open={open}
        onOpenChange={setOpen}
        busy={pending}
        title="Withdraw your reopening request?"
        hint="The Manager won't see it any more, and the application stays closed. You can send a new request later."
        closeLabel="Close"
        foot={
          <>
            <Button variant="warn" size="wide" pending={pending} onClick={withdraw}>
              {pending ? "Withdrawing…" : "Withdraw request"}
            </Button>
            <Button variant="ghost" size="wide" aria-disabled={pending} onClick={() => setOpen(false)}>
              Keep it
            </Button>
          </>
        }
      >
        {null}
      </Sheet>
    </div>
  )
}
