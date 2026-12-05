"use client"

import { useState, useTransition } from "react"

import { Button, Note, Sheet, toast } from "@/components/kit"

import { approveMarketingAgent } from "./actions"
import "./agents.css"

// Approve, at the top of a Pending agent's sheet (#669). It asks the Manager to confirm
// the agent's name, code and email first, since approval can't be undone and
// the invite goes to that email. With `emailUnknown` (the emails couldn't be
// read) it can't be pressed, so no agent is approved without their invite.
// `mobile`: a new agent who signed up by mobile, whose login is that number;
// approval texts it that they can sign in.
export function ApproveAgentSheet({
  agent,
  email,
  mobile = null,
  open,
  onOpenChange,
}: {
  agent: { id: string; fullName: string; code: string }
  email: string | null
  mobile?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function changeOpen(next: boolean) {
    if (pending) return
    setRefusal(null)
    onOpenChange(next)
  }

  function approve() {
    setRefusal(null)
    startTransition(async () => {
      let outcome
      try {
        outcome = await approveMarketingAgent(agent.id, { fullName: agent.fullName, code: agent.code }, email)
      } catch {
        outcome = {
          status: "refused" as const,
          message: "The approval could not be confirmed. Reload the page to see whether it went through.",
        }
      }
      if (outcome.status !== "approved") return setRefusal(outcome.message)
      onOpenChange(false)
      // Approved, but the invite email did not go: a warning, so the Manager sends it again.
      const inviteMissed = "inviteSent" in outcome && !outcome.inviteSent && Boolean(email)
      // Approved, but the approval SMS did not go: a warning, so the Manager tells them.
      const smsMissed = "smsMissed" in outcome && outcome.smsMissed === true
      // Approved with its invite is news, as the prototype's toast example shows it.
      toast(outcome.message, {
        tone: inviteMissed || smsMissed ? "wait" : "info",
      })
    })
  }

  return (
    <Sheet
      open={open}
      onOpenChange={changeOpen}
      title={`Approve ${agent.fullName}?`}
      // Both sentences are the dialog's description, as on main, so a screen
      // reader hears the address the invite goes to before Approve.
      hint={
        <>
          Their code <span className="ag-mono ag-strong">{agent.code}</span> will give families the interview discount. Approval can&apos;t be undone.{" "}
          {email ? (
            <>
              An invite to set a password goes to <span className="ag-strong">{email}</span>. Check it is theirs.
            </>
          ) : mobile ? (
            <>
              They signed up with their mobile, so an SMS goes to <span className="ag-strong">{mobile}</span> telling them they can sign in.
            </>
          ) : (
            "They have no email, so no invite goes out. Tell them yourself, by WhatsApp or a call."
          )}
        </>
      }
      closeLabel="Close"
      foot={
        <>
          <Button size="wide" onClick={approve} pending={pending}>
            {pending ? "Approving…" : `Approve ${agent.code}`}
          </Button>
          <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} disabled={pending}>
            Cancel
          </Button>
        </>
      }
    >
      {refusal && (
        <Note tone="bad" role="alert">
          {refusal}
        </Note>
      )}
    </Sheet>
  )
}
