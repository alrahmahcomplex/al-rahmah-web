"use client"

import { useActionState, useState } from "react"

import { AGENT_SESSION, OtherSessionNotice } from "@/app/auth/other-session-notice"
import { BrandCard, PublicCentre, PublicPage } from "@/components/brand/brand-card"
import { Button, ButtonLink, FieldStack, FinishedState, SignInPasswordField, StatusLine, TaskTitle, TextLinkTo } from "@/components/kit"
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password"

import { setInvitePassword, type AcceptInviteState } from "./actions"

const EXPIRED = "This invite link has expired or was already used. Ask an Admissions Manager to send a new one."

const MESSAGES: Record<NonNullable<AcceptInviteState>["error"], string> = {
  "password-too-short": `Use at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
  "password-mismatch": "The two passwords don't match.",
  "invalid-link": EXPIRED,
  deactivated: "Your staff account was deactivated before you accepted the invite. Ask an Admissions Manager to reactivate it.",
  "not-staff": "This account is not on the staff list. Ask an Admissions Manager to invite you.",
  "password-not-saved": "Your password could not be saved. Try again in a moment.",
  "joined-unavailable": "Your password is set, but the staff side isn't answering right now. Sign in with it in a moment.",
  unavailable: "Something went wrong. Open the link from your email again in a moment.",
  "agent-session": AGENT_SESSION,
}

// Errors after which the link is spent, so the form goes away.
const FINAL = new Set<keyof typeof MESSAGES>(["invalid-link", "deactivated", "not-staff", "joined-unavailable"])

export function ConfirmForm({ tokenHash, agentSession = false }: { tokenHash: string | null; agentSession?: boolean }) {
  const [state, formAction, pending] = useActionState(setInvitePassword, null)
  const [showPassword, setShowPassword] = useState(false)
  const message = state ? MESSAGES[state.error] : null
  const showForm = tokenHash !== null && !(state && FINAL.has(state.error))
  // A link with no token, or one already used or out of date (#509).
  const expired = !tokenHash || state?.error === "invalid-link"

  if (expired) return <ExpiredInvite />

  return (
    <PublicPage layout="centre">
      <PublicCentre>
        {/* The sign-in card (components/brand/brand-card.tsx), at most 90% of a phone's width. */}
        <BrandCard className="max-w-[90vw]">
          <TaskTitle intro={showForm ? "You'll use it with your email address to sign in to the staff side." : undefined}>Set your password</TaskTitle>

          {agentSession && tokenHash ? (
            <OtherSessionNotice
              message={AGENT_SESSION}
              back={`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=invite`}
            />
          ) : showForm ? (
            <FieldStack as="form" action={formAction}>
              <input type="hidden" name="token_hash" value={tokenHash ?? ""} />

              {(["password", "confirm"] as const).map((field) => (
                <SignInPasswordField
                  key={field}
                  id={field}
                  label={field === "password" ? "New password" : "Confirm new password"}
                  autoComplete="new-password"
                  required
                  minLength={MINIMUM_PASSWORD_LENGTH}
                  shown={showPassword}
                  onToggle={field === "password" ? () => setShowPassword((shown) => !shown) : undefined}
                  toggleLabels={field === "password" ? { show: "Show passwords", hide: "Hide passwords" } : undefined}
                />
              ))}

              {message && (
                <StatusLine centred>{message}</StatusLine>
              )}

              <Button type="submit" size="wide" chevron pending={pending}>
                {pending ? "Saving..." : "Set password"}
              </Button>
            </FieldStack>
          ) : (
            <FinishedState mark="none">
              <StatusLine centred>{message}</StatusLine>
              <TextLinkTo href="/auth" className="self-center">
                Go to sign-in
              </TextLinkTo>
            </FinishedState>
          )}
        </BrandCard>
      </PublicCentre>
    </PublicPage>
  )
}

/** The invite link is spent or out of date: the not-found picture in place of the logo, and Go to sign-in as the card's one action. */
function ExpiredInvite() {
  return (
    <PublicPage layout="centre">
      <PublicCentre>
        <BrandCard plain className="max-w-[90vw]">
          <FinishedState
            picture="notfound"
            level={1}
            role="alert"
            title="This invite link has expired"
            hint="It may be old or already used. Ask an Admissions Manager to send a new one."
          >
            <ButtonLink href="/auth" size="wide" chevron>
              Go to sign-in
            </ButtonLink>
          </FinishedState>
        </BrandCard>
      </PublicCentre>
    </PublicPage>
  )
}
