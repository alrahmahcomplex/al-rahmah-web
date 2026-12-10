"use client"

import { useId, useState, useTransition } from "react"

import { Button, ButtonRow, Field, FieldGroup, FieldHint, Note, Sheet, StatusLine, toast } from "@/components/kit"
import { spacedPhone } from "@/lib/format"
import { orLost } from "@/lib/save"
import { tanzaniaTime } from "@/lib/school-calendar"
import type { QueueClaim } from "@/lib/services/agent-email-claims"

import { confirmAgentEmailClaim, rejectAgentEmailClaim } from "./claim-actions"
import type { ClaimOutcome } from "./claim-outcome"
import "./agents.css"

// An email claim waiting on an agent (#193), in the agent's sheet (#669):
// what the person typed beside what the record holds, for each attempt. The
// Manager phones first, then confirms one attempt (which rejects the
// others), rejects one, or saves a corrected email and sends the invite.

const LOST: ClaimOutcome = { status: "refused", message: "The request was lost. Reload the page to see whether it went through." }

type ClaimAgent = { fullName: string; email: string | null; phone: string | null }

export function ClaimAttempt({ agent, claim, canApprove }: { agent: ClaimAgent; claim: QueueClaim; canApprove: boolean }) {
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function run(work: () => Promise<ClaimOutcome>) {
    setRefusal(null)
    startTransition(async () => {
      const outcome: ClaimOutcome = await orLost(() => work(), LOST)
      if (outcome.status === "done") toast(outcome.message)
      else setRefusal(outcome.message)
    })
  }

  const differs = (typed: string, held: string | null) => (held === null || typed.trim().toUpperCase() !== held.trim().toUpperCase() ? "" : undefined)
  return (
    <div className="ag-claim">
      <dl className="ag-cmp">
        <dt />
        <dd className="ag-cmp-h">Typed</dd>
        <dd className="ag-cmp-h">On record</dd>
        <dt>Name</dt>
        <dd data-diff={differs(claim.fullName, agent.fullName)}>{claim.fullName}</dd>
        <dd>{agent.fullName}</dd>
        <dt>Email</dt>
        <dd data-diff={differs(claim.email, agent.email)}>{claim.email}</dd>
        <dd>{agent.email ?? <span className="ag-quiet">None</span>}</dd>
        {/* What a claim on an agent imported with no mobile typed (#463): not checked. */}
        {claim.phone && (
          <>
            <dt>Mobile</dt>
            <dd data-diff={differs(claim.phone, agent.phone)}>{spacedPhone(claim.phone)}</dd>
            <dd>{agent.phone ? spacedPhone(agent.phone) : <span className="ag-quiet">None</span>}</dd>
          </>
        )}
      </dl>
      <FieldHint>
        Claimed <time dateTime={claim.claimedAt}>{tanzaniaTime(claim.claimedAt)}</time>
      </FieldHint>
      {canApprove && (
        <div className="ag-cell">
          <ButtonRow>
            <Button
              size="small"
              disabled={pending}
              aria-label={`Confirm ${claim.email} for ${agent.fullName}`}
              onClick={() => run(() => confirmAgentEmailClaim(claim.id, agent.fullName, null))}
            >
              Confirm
            </Button>
            <SaveAndSend agent={agent} claim={claim} disabled={pending} />
            <Button
              size="small"
              variant="ghost"
              disabled={pending}
              aria-label={`Reject ${claim.email} for ${agent.fullName}`}
              onClick={() => run(() => rejectAgentEmailClaim(claim.id))}
            >
              Reject
            </Button>
          </ButtonRow>
          {refusal && (
            <StatusLine>
              {refusal}
            </StatusLine>
          )}
        </div>
      )}
    </div>
  )
}

function SaveAndSend({ agent, claim, disabled }: { agent: ClaimAgent; claim: QueueClaim; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(claim.email)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const fieldId = useId()
  const hintId = useId()

  function changeOpen(next: boolean) {
    if (pending) return
    setOpen(next)
    setRefusal(null)
    if (next) setValue(claim.email)
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRefusal(null)
    startTransition(async () => {
      const outcome: ClaimOutcome = await orLost(() => confirmAgentEmailClaim(claim.id, agent.fullName, value), LOST)
      if (outcome.status === "refused") return setRefusal(outcome.message)
      setOpen(false)
      toast(outcome.message)
    })
  }

  return (
    <>
      <Button size="small" variant="ghost" disabled={disabled} onClick={() => changeOpen(true)} aria-label={`Save and send invite for ${agent.fullName}`}>
        Save and send invite
      </Button>
      <Sheet
        open={open}
        onOpenChange={changeOpen}
        title={`Save and send invite for ${agent.fullName}`}
        hint={`Correct the email as ${agent.fullName} gave it on the phone. Saving confirms this claim, rejects any other attempts, and sends the invite.`}
        hintId={hintId}
        closeLabel="Close"
        foot={
          <>
            <Button type="submit" form={`${fieldId}-form`} size="wide" pending={pending}>
              {pending ? "Saving…" : "Save and send invite"}
            </Button>
            <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={pending}>
              Cancel
            </Button>
          </>
        }
      >
        <form id={`${fieldId}-form`} onSubmit={save} className="ag-stack">
          <FieldGroup>
            <Field
              id={fieldId}
              size="compact"
              alignStart
              icon="mail"
              type="email"
              placeholder="Email"
              aria-label="Email"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              required
              aria-describedby={hintId}
            />
          </FieldGroup>
          {refusal && (
            <Note tone="bad" role="alert">
              {refusal}
            </Note>
          )}
        </form>
      </Sheet>
    </>
  )
}
