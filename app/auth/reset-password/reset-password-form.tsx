"use client"

import { useActionState } from "react"

import { ACCOUNT_COPY, type AccountMessage } from "@/app/discount-code/account-copy"
import { AccountMessageView } from "@/app/discount-code/account-message"
import { LINK_REQUEST_COPY } from "@/app/discount-code/link-request-copy"
import { ExpiredLink } from "@/app/discount-code/link-request-form"
import { Hint } from "@/components/guided-form"
import { Button, ButtonLink, FieldGroup, FinishedState, Note, PasswordField, TaskTitle, TextLinkTo } from "@/components/kit"
import type { Language } from "@/lib/language"
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password"
import { AGENTS_ORIGIN, PORTAL_ORIGIN } from "@/lib/site-hosts"

import { LOGIN_COPY } from "../copy"
import { resetPassword, type ResetPasswordState } from "./actions"

type ErrorKey = Extract<NonNullable<ResetPasswordState>, { error: string }>["error"]

// After these the link is spent or the account can't sign in, so the form goes away.
const FINAL = new Set<ErrorKey>(["invalid-link", "deactivated", "switched-off", "retired", "access-off", "no-account"])

function messageFor(language: Language, error: Exclude<ErrorKey, "invalid-link">): AccountMessage {
  switch (error) {
    case "password-too-short":
    case "password-mismatch":
    case "password-not-saved":
    case "unavailable":
      return ACCOUNT_COPY[language].messages[error]
    default:
      // Who may sign in, worded as /auth words it.
      return LOGIN_COPY[language].messages[error]
  }
}

// The shared reset page's form (#265), for staff and agents alike. An
// expired or used link shows "Tuma kiungo kipya" instead.
export function ResetPasswordForm({
  language,
  tokenHash,
  officePhone,
}: {
  language: Language
  tokenHash: string | null
  officePhone: string
}) {
  const copy = ACCOUNT_COPY[language]
  const reset = LINK_REQUEST_COPY[language]
  const [state, formAction, pending] = useActionState(resetPassword, null)

  if (state && "savedMoved" in state) {
    const login = LOGIN_COPY[language]
    const target = state.savedMoved
    const words = target === "agents" ? login.savedMovedAgents : login.savedMovedPortal
    const href = target === "agents" ? `${AGENTS_ORIGIN}/auth?from=moved` : `${PORTAL_ORIGIN}/auth`
    const cta = target === "agents" ? login.openAgents : login.openPortal
    return (
      <FinishedState title={reset.resetHeading} level={1}>
        <Note tone="good">
          <span>
            {words.before}
            <b>{words.host}</b>
            {words.after}
          </span>
        </Note>
        <ButtonLink href={href} size="slim" chevron>
          {cta}
        </ButtonLink>
      </FinishedState>
    )
  }

  const error: ErrorKey | null = !tokenHash ? "invalid-link" : (state?.error ?? null)

  if (error === "invalid-link") return <ExpiredLink language={language} officePhone={officePhone} />

  const message = error ? messageFor(language, error) : null
  const showForm = !(error && FINAL.has(error))

  return (
    <div className="flex flex-col">
      <TaskTitle intro={showForm ? reset.resetIntro : undefined} className="mb-5">
        {reset.resetHeading}
      </TaskTitle>

      {showForm ? (
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="token_hash" value={tokenHash ?? ""} />
          <FieldGroup>
            <PasswordField
              id="password"
              name="password"
              aria-label={copy.newPassword}
              placeholder={copy.newPassword}
              autoComplete="new-password"
              required
              showLabel={copy.showPassword}
              hideLabel={copy.hidePassword}
              aria-describedby="password-rule"
              minLength={MINIMUM_PASSWORD_LENGTH}
            />
            <Hint id="password-rule" className="pl-5">
              {copy.passwordRule}
            </Hint>
          </FieldGroup>
          <PasswordField
            id="confirm"
            name="confirm"
            aria-label={copy.confirmPassword}
            placeholder={copy.confirmPassword}
            autoComplete="new-password"
            required
            showLabel={copy.showPassword}
            hideLabel={copy.hidePassword}
            minLength={MINIMUM_PASSWORD_LENGTH}
          />

          {message && <AccountMessageView language={language} message={message} />}

          <Button type="submit" size="wide" chevron pending={pending}>
            {pending ? copy.saving : copy.setPassword}
          </Button>
        </form>
      ) : (
        <div className="flex flex-col items-center gap-4">
          {message && <AccountMessageView language={language} message={message} />}
          <TextLinkTo href="/auth">{copy.goToSignIn}</TextLinkTo>
        </div>
      )}
    </div>
  )
}
