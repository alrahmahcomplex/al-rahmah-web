"use client"

import { useActionState, useState } from "react"

import { ContinuePill, Hint } from "@/components/guided-form"
import { FieldGroup, FieldStack, FinishedState, GuidedPasswordField, TaskTitle, TextLinkTo } from "@/components/kit"
import type { Language } from "@/lib/language"
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password"

import { ACCOUNT_COPY } from "../account-copy"
import { AccountMessageView } from "../account-message"
import { ExpiredLink } from "../link-request-form"
import { setAgentPassword, type SetAgentPasswordState } from "./actions"

type ErrorKey = NonNullable<SetAgentPasswordState>["error"]

// Errors after which the link is spent or can't be used here, so the form goes away.
const FINAL = new Set<ErrorKey>(["invalid-link", "switched-off", "retired", "access-off", "not-agent", "joined-unavailable"])

// For the invite link. Reset links land on the shared reset page (#265). A
// link that has expired or was used shows "Tuma kiungo kipya" instead.
export function SetPasswordForm({
  language,
  tokenHash,
  officePhone,
}: {
  language: Language
  tokenHash: string | null
  officePhone: string
}) {
  const copy = ACCOUNT_COPY[language]
  const [state, formAction, pending] = useActionState(setAgentPassword, null)
  const [shown, setShown] = useState(false)
  const error: ErrorKey | null = !tokenHash ? "invalid-link" : (state?.error ?? null)
  const message = error ? copy.messages[error] : null
  const showForm = tokenHash !== null && !(error && FINAL.has(error))

  if (error === "invalid-link") return <ExpiredLink language={language} officePhone={officePhone} guided />

  // The account card (AccountShell) spaces the title and the form 20px apart.
  return (
    <>
      <TaskTitle as="h2" intro={showForm ? copy.setPasswordIntro : undefined}>
        {copy.setPasswordHeading}
      </TaskTitle>

      {showForm ? (
        <FieldStack as="form" action={formAction}>
          <input type="hidden" name="token_hash" value={tokenHash ?? ""} />
          <FieldGroup>
            <GuidedPasswordField
              id="password"
              label={copy.newPassword}
              shown={shown}
              toggle={{ onToggle: () => setShown((value) => !value), show: copy.showPassword, hide: copy.hidePassword }}
              autoComplete="new-password"
              required
              minLength={MINIMUM_PASSWORD_LENGTH}
              aria-describedby="password-rule"
            />
            <Hint id="password-rule" inset>
              {copy.passwordRule}
            </Hint>
          </FieldGroup>
          <GuidedPasswordField id="confirm" label={copy.confirmPassword} shown={shown} autoComplete="new-password" required minLength={MINIMUM_PASSWORD_LENGTH} />

          {message && <AccountMessageView language={language} message={message} />}

          <ContinuePill type="submit" pending={pending} disabled={pending}>
            {pending ? copy.saving : copy.setPassword}
          </ContinuePill>
        </FieldStack>
      ) : (
        <FinishedState mark="none">
          {message && <AccountMessageView language={language} message={message} />}
          {!message?.signIn && (
            <TextLinkTo href="/auth" tap className="self-center">
              {copy.goToSignIn}
            </TextLinkTo>
          )}
        </FinishedState>
      )}
    </>
  )
}
