"use client"

import { useEffect, useState, useTransition } from "react"

import { Button, Checkbox, KeyValueList, KeyValueRows, LoadingLine, Note, Sheet, toast } from "@/components/kit"
import { tanzaniaTime } from "@/lib/school-calendar"

import { readAgentSignIn, removeSignIn, type SignInAnswer } from "./sign-in-actions"
import "./agents.css"

type Agent = { id: string; fullName: string; code: string }

const LOST = "The sign-in could not be read just now. Try again in a moment."

// Remove this sign-in (#503, prototype v58 R1 and R2): the agent's More menu
// holds it as a red item, on a joined agent, for staff with agents.approve
// (Remove sign-in, #669).
// The sheet names what the agent signs in with and since when, so the
// office can check it against the real agent on the phone.
export function RemoveSignInSheet({ agent, open, onOpenChange }: { agent: Agent; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [signIn, setSignIn] = useState<SignInAnswer | { status: "loading" }>({
    status: "loading",
  })
  const [closeEmail, setCloseEmail] = useState(true)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  // Each opening starts afresh and reads the sign-in again: the sheet shows the one the removal meets.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setRefusal(null)
      setCloseEmail(true)
      setSignIn({ status: "loading" })
    }
  }
  useEffect(() => {
    if (!open) return
    let current = true
    readAgentSignIn(agent.id)
      .then((answer) => current && setSignIn(answer))
      .catch(() => current && setSignIn({ status: "refused", message: LOST }))
    return () => {
      current = false
    }
  }, [open, agent.id])

  function changeOpen(next: boolean) {
    if (pending) return
    onOpenChange(next)
  }

  function remove() {
    if (signIn.status !== "ready") return
    const login = signIn.login
    setRefusal(null)
    startTransition(async () => {
      let outcome
      try {
        outcome = await removeSignIn(agent.id, closeEmail, login)
      } catch {
        outcome = {
          status: "refused" as const,
          message: "We lost the answer, so the sign-in may or may not have been removed. Reload the page to check.",
        }
      }
      if (outcome.status === "refused") return setRefusal(outcome.message)
      onOpenChange(false)
      toast(outcome.message, { tone: "good" })
    })
  }

  return (
    <Sheet
      open={open}
      onOpenChange={changeOpen}
      title="Remove this sign-in?"
      hint={`${agent.fullName} (${agent.code})`}
      closeLabel="Close"
      foot={
        <>
          <Button variant="bad" size="wide" onClick={remove} disabled={pending || signIn.status !== "ready"}>
            {pending ? "Removing…" : "Remove this sign-in"}
          </Button>
          <Button variant="ghost" size="wide" onClick={() => changeOpen(false)} aria-disabled={pending}>
            Cancel
          </Button>
        </>
      }
    >
      <>
        {signIn.status === "loading" && <LoadingLine>Reading the sign-in…</LoadingLine>}
        {signIn.status === "refused" && (
          <Note tone="bad" role="alert">
            {signIn.message}
          </Note>
        )}
        {signIn.status === "ready" && (
          <KeyValueRows>
            <KeyValueList
              items={[
                { key: "Signs in with", value: signIn.signedInWith },
                {
                  key: "Joined",
                  value: signIn.joinedAt ? tanzaniaTime(signIn.joinedAt) : "Unknown",
                  numeric: true,
                },
              ]}
            />
          </KeyValueRows>
        )}
        <Note tone="wait">This person is signed out everywhere, and the code goes back to &quot;Not joined&quot;. The code, names and students stay.</Note>
        <Checkbox
          label="Close email self-confirm on this code until the real agent is set up"
          checked={closeEmail}
          onCheckedChange={setCloseEmail}
          disabled={pending}
        />
        {refusal && (
          <Note tone="bad" role="alert">
            {refusal}
          </Note>
        )}
      </>
    </Sheet>
  )
}
