"use client"

import { useActionState, useState } from "react"

import { AGENT_SESSION, OtherSessionNotice } from "@/app/auth/other-session-notice"
import { BrandCard, PublicPage } from "@/components/brand/brand-card"
import { Hint } from "@/components/guided-form"
import { Icon } from "@/components/icons"
import { Illustration } from "@/components/illustrations"
import { Button, ButtonLink, StatusLine, TaskTitle, TextLinkTo } from "@/components/kit"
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

const INPUT =
  "w-full bg-white border border-blue-600/30 rounded-full h-11 pl-10 pr-10 outline-none focus:border-blue-600 transition-colors font-exo font-light italic placeholder:text-slate-400 text-slate-800 text-[12px]"

export function ConfirmForm({ tokenHash, agentSession = false }: { tokenHash: string | null; agentSession?: boolean }) {
  const [state, formAction, pending] = useActionState(setInvitePassword, null)
  const [showPassword, setShowPassword] = useState(false)
  const message = state ? MESSAGES[state.error] : null
  const showForm = tokenHash !== null && !(state && FINAL.has(state.error))
  // A link with no token, or one already used or out of date (#509).
  const expired = !tokenHash || state?.error === "invalid-link"

  if (expired) return <ExpiredInvite />

  return (
    <PublicPage className="relative flex w-full items-center justify-center p-4 sm:p-8">
      {/* The sign-in card (components/brand/brand-card.tsx), at most 90% of a phone's width. */}
      <BrandCard className="max-w-[90vw]">
        <TaskTitle intro={showForm ? "You'll use it with your email address to sign in to the staff side." : undefined} className={showForm ? "mb-5" : "mb-2"}>
          Set your password
        </TaskTitle>

        {agentSession && tokenHash ? (
          <OtherSessionNotice
            message={AGENT_SESSION}
            back={`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=invite`}
          />
        ) : showForm ? (
          <form action={formAction} className="w-full flex flex-col gap-3">
            <input type="hidden" name="token_hash" value={tokenHash ?? ""} />

            {(["password", "confirm"] as const).map((field) => (
              <div key={field} className="relative">
                <label htmlFor={field} className="sr-only">
                  {field === "password" ? "New password" : "Confirm new password"}
                </label>
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Icon name="lock" size={16} />
                </div>
                <input
                  id={field}
                  name={field}
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder={field === "password" ? "New password" : "Confirm new password"}
                  className={INPUT}
                  required
                  minLength={MINIMUM_PASSWORD_LENGTH}
                />
                {field === "password" && (
                  <button
                    type="button"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-label={showPassword ? "Hide passwords" : "Show passwords"}
                    aria-pressed={showPassword}
                    data-icon-host=""
                    className="absolute inset-y-0 right-0 pr-4 flex items-center focus:outline-none"
                  >
                    <Icon name={showPassword ? "eye-off" : "eye"} size={18} />
                  </button>
                )}
              </div>
            ))}

            {message && (
              <StatusLine centred>{message}</StatusLine>
            )}

            <Button type="submit" size="wide" chevron pending={pending}>
              {pending ? "Saving..." : "Set password"}
            </Button>
          </form>
        ) : (
          <div className="flex flex-col items-center gap-4">
            <StatusLine centred>{message}</StatusLine>
            <TextLinkTo href="/auth">Go to sign-in</TextLinkTo>
          </div>
        )}
      </BrandCard>
    </PublicPage>
  )
}

/** The invite link is spent or out of date: the not-found picture in place of the logo, and Go to sign-in as the card's one action. */
function ExpiredInvite() {
  return (
    <PublicPage className="relative flex w-full items-center justify-center p-4 sm:p-8">
      <BrandCard plain className="max-w-[90vw]">
        <div className="flex flex-col items-center text-center">
          <Illustration name="notfound" size={150} className="mb-2" />
          <TaskTitle className="mb-2">This invite link has expired</TaskTitle>
          <Hint role="alert" className="text-[15px]">
            It may be old or already used. Ask an Admissions Manager to send a new one.
          </Hint>
          <ButtonLink href="/auth" size="wide" chevron className="mt-6">
            Go to sign-in
          </ButtonLink>
        </div>
      </BrandCard>
    </PublicPage>
  )
}
