"use client"

import { useState, useTransition } from "react"

import { Button, TextLink, toast } from "@/components/kit"

import { sendMarketingAgentInvite } from "./invite-actions"
import "./agents.css"

type Agent = { id: string; fullName: string; code: string }

// Send invite (or Resend invite) in the Account section of the agent's sheet
// (#669), and as a link in the record page's key facts (#670), for staff
// with agents.approve. Adding or correcting the email is Edit agent's job now.
// The link has no room under it, so a refusal shows as a toast.
export function SendInviteButton({ agent, email, everSent, link = false }: { agent: Agent; email: string; everSent: boolean; link?: boolean }) {
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const label = everSent ? "Resend invite" : "Send invite"

  function send() {
    setRefusal(null)
    startTransition(async () => {
      let outcome
      try {
        outcome = await sendMarketingAgentInvite(agent.id, email)
      } catch {
        outcome = { status: "refused" as const, message: "Invite not sent: the request was lost. Reload the page to see whether it went." }
      }
      if (outcome.status === "sent") toast(outcome.message)
      else if (link) toast(outcome.message, { tone: "bad" })
      else setRefusal(outcome.message)
    })
  }

  if (link) {
    return (
      <TextLink onClick={send} disabled={pending} aria-label={`${label} to ${agent.fullName}`}>
        {pending ? "Sending…" : label}
      </TextLink>
    )
  }

  return (
    <div className="ag-cell">
      <div className="ag-row">
        <Button size="small" variant="ghost" onClick={send} pending={pending} aria-label={`${label} to ${agent.fullName}`}>
          {pending ? "Sending…" : label}
        </Button>
      </div>
      {refusal && (
        <p role="alert" className="ag-error">
          {refusal}
        </p>
      )}
    </div>
  )
}
