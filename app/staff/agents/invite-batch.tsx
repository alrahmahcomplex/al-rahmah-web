"use client"

import { useState, useTransition } from "react"

import { Button, Note, Sheet, toast } from "@/components/kit"

import { sendMarketingAgentInviteBatch } from "./invite-batch-actions"
import type { BatchActionOutcome } from "./invite-batch-outcome"
import "./agents.css"

// Send invites on the title line (#192; #669, spec #666 decision 14): one
// batch to the Approved agents with an email and no invite yet, oldest
// approval first, at most `batchLimit`. Its only result is a toast with the
// counts; a failed invite shows as Invite failed in the Account column.
export function SendInvites({
  importBatchId,
  waiting,
  batchLimit,
  budget,
  blocked,
}: {
  // The import the list shows, so the batch sends only to its agents.
  importBatchId: string | null
  // How many agents wait for an invite.
  waiting: number
  batchLimit: number
  // "Today: 41 of 100 emails left.", or null when it couldn't be read.
  budget: string | null
  // Why no batch can be sent now (access off, no budget set), or null.
  blocked: string | null
}) {
  const [open, setOpen] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const count = Math.min(waiting, batchLimit)
  const why = blocked ?? (count === 0 ? "Every Approved agent with an email has an invite." : null)

  function changeOpen(next: boolean) {
    if (pending) return
    setOpen(next)
    setRefusal(null)
  }

  function send() {
    setRefusal(null)
    startTransition(async () => {
      let outcome: BatchActionOutcome
      try {
        outcome = await sendMarketingAgentInviteBatch(importBatchId)
      } catch {
        setRefusal("The batch didn't answer before it stopped. Reload the page to see each agent's account.")
        return
      }
      if (outcome.status === "refused") return setRefusal(outcome.message)
      setOpen(false)
      toast(outcome.message, outcome.status === "stopped" ? { tone: "bad" } : undefined)
    })
  }

  return (
    <>
      <Button variant="ghost" icon="mail" onClick={() => changeOpen(true)}>
        Send invites
      </Button>
      <Sheet
        open={open}
        onOpenChange={changeOpen}
        title={why ? "No invites to send" : `Send invites to ${count} ${count === 1 ? "agent" : "agents"}?`}
        closeLabel="Close"
        foot={
          why ? undefined : (
            <>
              <Button size="wide" onClick={send} pending={pending}>
                {pending ? "Sending…" : `Send ${count} ${count === 1 ? "invite" : "invites"}`}
              </Button>
              <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={pending}>
                Cancel
              </Button>
            </>
          )
        }
      >
        <p className="kit-text">{why ?? "Approved agents with an email and no invite yet."}</p>
        {!why && budget && <p className="kit-quiet">{budget}</p>}
        {refusal && (
          <Note tone="bad" role="alert">
            {refusal}
          </Note>
        )}
      </Sheet>
    </>
  )
}
