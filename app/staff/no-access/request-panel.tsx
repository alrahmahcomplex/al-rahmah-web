"use client"

import { useState, useTransition } from "react"

import { NoAccess, toast, type AccessRequestState } from "@/components/kit"
import type { Permission } from "@/lib/permissions"
import type { AccessRequestPage } from "@/lib/services/access-requests"

import { askForAccess } from "./actions"

// The No access state with its request: Request access sends it (Sending…),
// then the button stays Request sent. A refusal is told in a toast and the
// button stays as it was.
export function RequestAccessPanel({
  thing,
  page,
  needs,
  initial,
}: {
  thing: string
  page: AccessRequestPage
  needs: Permission[]
  initial: AccessRequestState
}) {
  const [request, setRequest] = useState(initial)
  const [sending, start] = useTransition()

  function send() {
    start(async () => {
      const sent = await askForAccess(page, needs)
      if (!sent.ok) {
        toast(sent.message, { tone: "bad" })
        return
      }
      setRequest({ state: "sent", to: sent.to })
      toast(`Request sent to ${sent.to}.`, { tone: "good" })
    })
  }

  return <NoAccess thing={thing} request={request} onRequest={send} sending={sending} />
}
