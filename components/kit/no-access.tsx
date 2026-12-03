"use client"

import { cn } from "@/lib/utils"

import { Button } from "./button"
import "./kit.css"
import "./school-parts.css"
import { EmptyState } from "./states"

/**
 * Where the person's request for access stands. `ask`: none yet, or one was
 * granted and taken back. `sent`: waiting on `to`. `declined`: `by` declined
 * it on `on` ("2 Dec"), and the person may ask again.
 */
export type AccessRequestState = { state: "ask"; to: string } | { state: "sent"; to: string } | { state: "declined"; by: string; on: string }

/**
 * No access (school split, prototype v6): the kit EmptyState with the
 * `locked` picture, "You don’t have access to <thing>.", a line saying who
 * gets the request, and one button: Request access, then a ghost Request sent
 * that can't be pressed, or Request again after a decline; while the request
 * is sent (`sending`), the button reads Sending… and waits. It stands where
 * the page's content would be; the page keeps its title. Presentational:
 * the caller reads the request and sends it.
 */
export function NoAccess({
  thing,
  request,
  onRequest,
  sending = false,
  className,
}: {
  /** What the person can't see: "applicants", "this family". */
  thing: string
  request: AccessRequestState
  /** Sends the request. Called from Request access and Request again. */
  onRequest?: () => void
  /** The request is being sent: the button reads Sending… and can't be pressed again. */
  sending?: boolean
  className?: string
}) {
  const line =
    request.state === "ask"
      ? `Send request to ${request.to} to get access.`
      : request.state === "sent"
        ? `Sent to ${request.to}. This opens once your role has access.`
        : `${request.by} declined on ${request.on}.`
  return (
    <EmptyState
      illustration="locked"
      className={cn("kit-noacc", className)}
      title={`You don’t have access to ${thing}.`}
      hint={<span role="status">{line}</span>}
      action={
        request.state === "sent" ? (
          <Button variant="ghost" size="small" icon="check" disabled>
            Request sent
          </Button>
        ) : (
          <Button size="small" pending={sending} onClick={onRequest}>
            {sending ? "Sending…" : request.state === "declined" ? "Request again" : "Request access"}
          </Button>
        )
      }
    />
  )
}
