"use client"

import { useActionState, useState, type InputHTMLAttributes } from "react"

import { ContinuePill, FieldInput, Hint } from "@/components/guided-form"
import { Icon } from "@/components/icons"
import { TaskTitle, TextLinkTo } from "@/components/kit"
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

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2 text-center">
        <TaskTitle as="h2">{copy.setPasswordHeading}</TaskTitle>
        {showForm && <p className="text-[15px] text-slate-600">{copy.setPasswordIntro}</p>}
      </div>

      {showForm ? (
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="token_hash" value={tokenHash ?? ""} />
          <div className="flex flex-col gap-1.5">
            <PasswordInput
              id="password"
              label={copy.newPassword}
              shown={shown}
              toggle={{ onToggle: () => setShown((value) => !value), show: copy.showPassword, hide: copy.hidePassword }}
              aria-describedby="password-rule"
            />
            <Hint id="password-rule" className="pl-5">
              {copy.passwordRule}
            </Hint>
          </div>
          <PasswordInput id="confirm" label={copy.confirmPassword} shown={shown} />

          {message && <AccountMessageView language={language} message={message} />}

          <ContinuePill type="submit" pending={pending} disabled={pending}>
            {pending ? copy.saving : copy.setPassword}
          </ContinuePill>
        </form>
      ) : (
        <div className="flex flex-col items-center gap-4">
          {message && <AccountMessageView language={language} message={message} />}
          {!message?.signIn && (
            <TextLinkTo href="/auth" tap>
              {copy.goToSignIn}
            </TextLinkTo>
          )}
        </div>
      )}
    </div>
  )
}

// A password pill, the kit icon field (#503, v57): the label is the
// placeholder inside the box, with an sr-only label that keeps its name.
// With `toggle`, it carries the show/hide eye; `shown` belongs to the form,
// so both boxes show or hide together.
function PasswordInput({
  id,
  label,
  shown,
  toggle,
  ...input
}: {
  id: string
  label: string
  shown: boolean
  toggle?: { onToggle: () => void; show: string; hide: string }
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type">) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <FieldInput
          id={id}
          name={id}
          placeholder={label}
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={MINIMUM_PASSWORD_LENGTH}
          alignStart
          icon={<Icon name="lock" />}
          {...input}
        />
        {toggle && (
          <button
            type="button"
            onClick={toggle.onToggle}
            aria-label={shown ? toggle.hide : toggle.show}
            aria-pressed={shown}
            className="absolute inset-y-0 right-1 my-auto grid size-11 place-items-center rounded-full text-slate-500 outline-none hover:text-slate-700 focus-visible:ring-3 focus-visible:ring-(color:--gf-focus-ring)"
          >
            <Icon name={shown ? "eye-off" : "eye"} />
          </button>
        )}
      </div>
    </div>
  )
}
