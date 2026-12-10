"use client"

import { useActionState, useEffect, useRef, useState, useTransition } from "react"

import {
  CallOffice,
  ChoiceTiles,
  ConfirmationNumber,
  ContinuePill,
  FieldInput,
  Hint,
  NoticeBox,
  QuestionTitle,
  StepIcon,
  type ConfirmationNumberHandle,
  type ConfirmationResult,
} from "@/components/guided-form"
import { FieldGroup, FieldStack, GuidedPasswordField, PublicCard, TaskTitle, TextLink, useCountdown } from "@/components/kit"
import { formatSeconds, localMobile } from "@/lib/format"
import type { Language } from "@/lib/language"
import { MINIMUM_PASSWORD_LENGTH } from "@/lib/password"
import { orLost } from "@/lib/save"

import { ACCOUNT_COPY } from "./account-copy"
import { COPY } from "./copy"
import { clearFlow, writeFlow, type SavedStep } from "./flow-state"
import type { DiscountCodeState } from "./outcome"
import { QuietCheck, useQuietCheck } from "./quiet-check"
import { SELF_CONFIRM_COPY } from "./self-confirm-copy"
import {
  checkSelfConfirmNumber,
  finishSelfConfirm,
  sendSelfConfirmEmail,
  sendSelfConfirmNumber,
  setNewAgentEmailAction,
  type CheckStatus,
  type NumberStatus,
} from "./self-confirm-actions"

// Self-confirm (#503 slice 3, prototype v58 states 2 to 5 and E1 to E8),
// after the code and names have matched: the agent chooses how to sign in.
// By mobile, a confirmation number to the mobile on record (or the typed
// one when none is on file), then a password; by email, today's invite.
//
// Each step looks as the approved prototype draws it (owner, prototype v5,
// 25 Nov 2026): its icon in a disc on top, the title, and the office's number
// at the foot. No progress bar: the answers are already sent, so there is
// nothing to go back to. The step is kept in the tab (./flow-state.ts), so a
// reload on Choose, Check your SMS or Set password comes back to it.

type Started = Extract<DiscountCodeState, { status: "self-confirm" }>
type Step = SavedStep | { at: "email"; email: string } | { at: "mobile-used" }
type Registered = Extract<DiscountCodeState, { status: "registered" }>
/** Why today's claim (or sign-up) by email didn't go on; null: the form moved on. */
export type ClaimProblem = "email" | "email-unusable" | "check-failed" | "rate-limited" | "unavailable"

const RESEND_SECONDS = 60

// "+255712345123" as the person types it: 0712345123.

// `onFinished` runs once the email is on its way or the password form is sent:
// the form's draft is no longer needed (#503 slice 4d). Without
// `onChangeEmail` the email is asked here, on the email path, when there is
// none yet (self-confirm's order, #503 slice 4d-b). `onRegistered`: a new
// agent's email went on their waiting code; the form shows today's finish.
// `startedAt`, `initialStep` and `initialSmsOff` bring a reloaded flow back.
// `onClaim`: with `started.emailClaim`, the email path sends the form again as
// today's claim (or sign-up), with this email and a new security check token
// (owner, prototype v6 item 3).
export function SelfConfirmFlow({
  language,
  officePhone,
  started,
  startedAt,
  initialStep,
  initialSmsOff = false,
  onChangeEmail,
  onFinished,
  onRegistered,
  onClaim,
}: {
  language: Language
  officePhone: string
  started: Started
  startedAt: number
  initialStep?: SavedStep
  initialSmsOff?: boolean
  onChangeEmail?: () => void
  onFinished?: () => void
  onRegistered?: (registered: Registered) => void
  onClaim?: (email: string, token: string) => Promise<ClaimProblem | null>
}) {
  const copy = SELF_CONFIRM_COPY[language]
  // The email path is open: self-confirm's own, or today's claim.
  const emailWay = started.emailOpen || started.emailClaim === true
  const [step, setStep] = useState<Step>(initialStep ?? { at: "choose" })
  const [problem, setProblem] = useState<string | null>(null)
  // No SMS could go to the mobile: the choice offers email only.
  const [smsOff, setSmsOff] = useState(initialSmsOff)
  const [pending, startWork] = useTransition()
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => heading.current?.focus({ preventScroll: true }), [step.at])

  // Keeps the step in the tab for a reload; a step that ends the flow here
  // (the email on its way, or the mobile in use elsewhere) clears it.
  useEffect(() => {
    if (step.at === "email" || step.at === "mobile-used") clearFlow()
    else writeFlow({ started, startedAt, step, smsOff })
  }, [started, startedAt, step, smsOff])

  const keepStep = () => {
    if (step.at !== "email" && step.at !== "mobile-used") writeFlow({ started, startedAt, step, smsOff })
  }

  const numberProblem = (status: NumberStatus["status"]): string =>
    status === "locked" ? copy.locked : status === "limited" ? copy.limited : status === "unavailable" ? copy.unavailable : copy.expired

  function sendNumber() {
    setProblem(null)
    startWork(async () => {
      const sent: NumberStatus = await orLost(() => sendSelfConfirmNumber(started.attempt), { status: "unavailable" })
      if (sent.status === "sent") return setStep({ at: "sms", masked: sent.masked, onRecord: sent.onRecord, sentAt: Date.now() })
      if (sent.status === "no-sms") {
        // No SMS can go to this mobile now: the choice again, with email only.
        // With email closed on the code too, the mobile stays, to try later.
        if (!emailWay) return setProblem(copy.unavailable)
        setSmsOff(true)
        setStep({ at: "choose" })
        setProblem(copy.unavailable)
        return
      }
      setProblem(numberProblem(sent.status))
    })
  }

  // The email typed on the form, or here.
  const [email, setEmail] = useState(started.email)

  function emailInstead() {
    setProblem(null)
    // Nothing on record and nothing typed yet, or today's claim, which always
    // takes the email typed here: ask for it first.
    if (started.emailClaim || (!started.emailOnRecord && !email.trim())) return setStep({ at: "ask-email" })
    sendEmail(email)
  }

  // Today's claim needs a security check token, as the form's own send does:
  // sent before the check has passed, it waits and goes on by itself.
  const claimCheck = useQuietCheck()
  const claimLater = useRef(() => {})
  useEffect(() => {
    claimLater.current = () => sendEmail(email)
  })

  // `field`: the token Cloudflare put in the form's hidden field, if any.
  function sendClaim(address: string, field: string | null) {
    const token = field || claimCheck.token()
    if (!token) return claimCheck.begin(() => claimLater.current())
    startWork(async () => {
      let problem: ClaimProblem | null
      try {
        problem = onClaim ? await onClaim(address, token) : "unavailable"
      } catch {
        problem = "unavailable"
      }
      if (problem === null) return
      // The token is spent once checked.
      claimCheck.reset()
      setProblem(
        problem === "email"
          ? COPY[language].problems.email
          : problem === "email-unusable"
            ? copy.emailUnusable
            : problem === "check-failed"
              ? COPY[language].checkFailed
              : problem === "rate-limited"
                ? COPY[language].rateLimited
                : copy.unavailable,
      )
    })
  }

  function sendEmail(address: string, field: string | null = null) {
    setProblem(null)
    if (started.emailClaim) return sendClaim(address, field)
    startWork(async () => {
      if (started.newAgent) {
        const set = await orLost(() => setNewAgentEmailAction(started.attempt, address), { status: "unavailable" as const })
        if (set.status === "registered") {
          clearFlow()
          onFinished?.()
          onRegistered?.(set)
          return
        }
        setProblem(set.status === "email-unusable" ? copy.emailUnusable : set.status === "no-email" ? COPY[language].problems.email : set.status === "expired" ? copy.expired : copy.unavailable)
        return
      }
      try {
        const sent = await sendSelfConfirmEmail(started.attempt, address)
        if (sent.status === "sent") {
          onFinished?.()
          return setStep({ at: "email", email: sent.email })
        }
        setProblem(sent.status === "email-unusable" ? copy.emailUnusable : sent.status === "no-email" ? copy.noEmail : sent.status === "limited" ? copy.limited : copy.unavailable)
      } catch {
        setProblem(copy.unavailable)
      }
    })
  }

  const call = <CallOffice label={COPY[language].call} phone={officePhone} />

  return (
    // The card spaces each step's parts as the sign-in card does: 20px apart.
    <PublicCard stack className="text-center">
      {step.at === "choose" && (
        <>
          <StepIcon name="lock" />
          <Choose key={String(smsOff)} copy={copy} started={smsOff ? { ...started, canText: false } : started} pending={pending} headingRef={heading} onMobile={sendNumber} onEmail={emailInstead} />
        </>
      )}
      {step.at === "sms" && (
        <>
          <StepIcon name="smscode" />
          <Sms
            // A new number starts the step afresh: empty boxes, no note.
            key={step.sentAt}
            copy={copy}
            attempt={started.attempt}
            step={step}
            headingRef={heading}
            pending={pending}
            onResend={sendNumber}
            // Email is closed on the code after Remove this sign-in with its tick.
            onEmail={emailWay ? emailInstead : null}
            onRight={(phone) => setStep({ at: "password", phone })}
            onMobileUsed={() => setStep({ at: "mobile-used" })}
          />
        </>
      )}
      {step.at === "ask-email" && (
        <>
          <StepIcon name="mail" />
          <form
            className="flex flex-col"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              const field = new FormData(event.currentTarget).get("cf-turnstile-response")
              sendEmail(email, typeof field === "string" ? field : null)
            }}
          >
            <FieldStack>
              <h1 ref={heading} tabIndex={-1} className="sr-only">
                {COPY[language].emailQuestion}
              </h1>
              <QuestionTitle htmlFor="self-confirm-email" hint={COPY[language].emailHint} hintId="self-confirm-email-hint">
                {COPY[language].emailQuestion}
              </QuestionTitle>
              <FieldInput
                id="self-confirm-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-describedby="self-confirm-email-hint"
              />
            </FieldStack>
            {/* Today's claim goes through the security check, out of sight unless it
                is slow or fails. Out of the gap stack: its 12px shows only while it does (#273). */}
            {started.emailClaim && <QuietCheck check={claimCheck} language={language} className="mt-3" />}
            <ContinuePill type="submit" pending={pending || claimCheck.waiting} disabled={pending || claimCheck.waiting} className="mt-3">
              {copy.continue}
            </ContinuePill>
          </form>
        </>
      )}
      {step.at === "email" && (
        <>
          <StepIcon name="mail" />
          <TaskTitle
            ref={heading}
            intro={
              <>
                {copy.emailSentTo} <span className="kit-strong kit-break">{step.email}</span>. {copy.spam}
              </>
            }
          >
            {copy.emailTitle}
          </TaskTitle>
          {!started.emailOnRecord && (
            <TextLink onClick={onChangeEmail ?? (() => setStep({ at: "ask-email" }))}>{copy.changeEmail}</TextLink>
          )}
        </>
      )}
      {step.at === "mobile-used" && (
        <>
          <TaskTitle ref={heading}>
            {copy.mobileUsedTitle}
          </TaskTitle>
          <NoticeBox role="alert" tone="info">
            {copy.mobileUsed}
          </NoticeBox>
          {emailWay && (
            <ContinuePill type="button" pending={pending} disabled={pending} onClick={emailInstead}>
              {copy.useEmail}
            </ContinuePill>
          )}
        </>
      )}
      {step.at === "password" && (
        <>
          <StepIcon name="lock" />
          <Password
            copy={copy}
            language={language}
            attempt={started.attempt}
            phone={step.phone}
            headingRef={heading}
            // Sent: a finished flow must not come back on a reload. A refusal puts it back.
            onSubmit={() => {
              clearFlow()
              onFinished?.()
            }}
            onRefused={keepStep}
          />
        </>
      )}
      {problem && (
        <NoticeBox role="alert" tone="info">
          {problem}
        </NoticeBox>
      )}
      {call}
    </PublicCard>
  )
}

type Copy = (typeof SELF_CONFIRM_COPY)[Language]

function Choose({
  copy,
  started,
  pending,
  headingRef,
  onMobile,
  onEmail,
}: {
  copy: Copy
  started: Started
  pending: boolean
  headingRef: React.RefObject<HTMLHeadingElement | null>
  onMobile: () => void
  onEmail: () => void
}) {
  // Email is closed on the code after Remove this sign-in with its tick; with
  // `emailClaim` it is today's claim, which the Marketing Office checks first.
  const emailWay = started.emailOpen || started.emailClaim === true
  const [choice, setChoice] = useState<string | null>(started.canText && emailWay ? null : started.canText ? "mobile" : emailWay ? "email" : null)
  const options = [
    ...(started.canText ? [{ value: "mobile", label: copy.byMobile, description: copy.byMobileHint }] : []),
    ...(emailWay ? [{ value: "email", label: copy.byEmail, description: started.emailClaim ? copy.byEmailOffice : copy.byEmailHint }] : []),
  ]
  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        {copy.chooseTitle}
      </h1>
      {/* The title, the line under it, then the choices, as the approved prototype draws it (v5, v6). */}
      <ChoiceTiles
        name="sign_in_with"
        legend={<QuestionTitle hint={copy.chooseIntro}>{copy.chooseTitle}</QuestionTitle>}
        layout="rows"
        options={options}
        value={choice}
        onChange={setChoice}
      />
      <ContinuePill type="button" pending={pending} disabled={pending || !choice} onClick={() => (choice === "mobile" ? onMobile() : onEmail())}>
        {copy.continue}
      </ContinuePill>
    </>
  )
}

function Sms({
  copy,
  attempt,
  step,
  headingRef,
  pending,
  onResend,
  onEmail,
  onRight,
  onMobileUsed,
}: {
  copy: Copy
  attempt: string
  step: Extract<Step, { at: "sms" }>
  headingRef: React.RefObject<HTMLHeadingElement | null>
  pending: boolean
  onResend: () => void
  onEmail: (() => void) | null
  onRight: (phone: string) => void
  onMobileUsed: () => void
}) {
  const boxes = useRef<ConfirmationNumberHandle>(null)
  const answer = useRef<CheckStatus | null>(null)
  const [note, setNote] = useState<CheckStatus | null>(null)
  const [noSms, setNoSms] = useState(false)
  const left = useCountdown(step.sentAt, RESEND_SECONDS)

  async function check(code: string): Promise<ConfirmationResult> {
    setNote(null)
    const checked: CheckStatus = await orLost(() => checkSelfConfirmNumber(attempt, code), { status: "unavailable" })
    answer.current = checked
    return checked.status === "right" ? "ok" : "bad"
  }
  function settled(result: ConfirmationResult) {
    const checked = answer.current
    if (result === "ok" && checked?.status === "right") return onRight(checked.phone)
    if (checked?.status === "mobile-used") return onMobileUsed()
    setNote(checked)
  }

  const noteText = (checked: CheckStatus) => {
    switch (checked.status) {
      case "wrong":
        return `${copy.wrong} ${copy.triesLeft} ${checked.triesLeft}`
      case "expired-number":
        return copy.expired
      case "locked":
        return copy.locked
      case "unavailable":
        return copy.unavailable
      default:
        return copy.expired
    }
  }

  return (
    <>
      <TaskTitle
        ref={headingRef}
        intro={
          step.masked ? (
            <>
              {copy.smsSentTo} <span className="kit-strong kit-num">{step.masked}</span>.
            </>
          ) : (
            copy.smsToRecord
          )
        }
      >
        {copy.smsTitle}
      </TaskTitle>
      {step.onRecord && !step.masked && (
        <NoticeBox role="note" tone="info">
          {copy.smsNotTyped}
        </NoticeBox>
      )}
      <ConfirmationNumber ref={boxes} label={copy.number} digitLabel={copy.digit} onComplete={check} onSettled={settled} disabled={pending} autoFocus />
      {note && (
        <NoticeBox role="alert" tone="info">
          {noteText(note)}
          {(note.status === "wrong" || note.status === "unavailable") && (
            <>
              <br />
              <TextLink onClick={() => (setNote(null), boxes.current?.reset())}>{copy.tryAgain}</TextLink>
            </>
          )}
          {note.status === "locked" && onEmail && (
            <>
              <br />
              <TextLink onClick={onEmail}>{copy.useEmail}</TextLink>
            </>
          )}
        </NoticeBox>
      )}
      <FieldStack>
        {/* Outlined across the card, with its countdown (the approved prototype v58). */}
        <ContinuePill variant="ghost" onClick={onResend} disabled={pending || left > 0} pending={pending} dimDisabled data-send-again>
          {left > 0 ? (
            <>
              {copy.sendAgainIn} <span className="kit-num">{formatSeconds(left)}</span>
            </>
          ) : note?.status === "expired-number" ? (
            copy.sendNew
          ) : (
            copy.sendAgain
          )}
        </ContinuePill>
        <TextLink onClick={() => setNoSms((open) => !open)} aria-expanded={noSms} className="self-center">
          {copy.noSms}
        </TextLink>
        {noSms && (
          <FieldStack className="text-left">
            <Hint>{copy.noSmsHint}</Hint>
            {onEmail && (
              <>
                <Hint>{copy.orEmail}</Hint>
                <ContinuePill type="button" pending={pending} disabled={pending} onClick={onEmail}>
                  {copy.useEmail}
                </ContinuePill>
              </>
            )}
          </FieldStack>
        )}
      </FieldStack>
    </>
  )
}

function Password({
  copy,
  language,
  attempt,
  phone,
  headingRef,
  onSubmit,
  onRefused,
}: {
  copy: Copy
  language: Language
  attempt: string
  phone: string
  headingRef: React.RefObject<HTMLHeadingElement | null>
  onSubmit?: () => void
  onRefused?: () => void
}) {
  const [state, formAction, pending] = useActionState(finishSelfConfirm, null)
  const form = useRef<HTMLFormElement>(null)
  // The security check, out of sight unless it is slow or fails (prototype v5).
  const check = useQuietCheck()
  const { reset } = check
  const refused = useRef(onRefused)
  useEffect(() => {
    refused.current = onRefused
  })
  useEffect(() => {
    if (!state) return
    // A refused password form: the token is spent, and the step stays for a reload.
    reset()
    refused.current?.()
  }, [state, reset])
  const waiting = pending || check.waiting
  const message =
    state?.error === "password-mismatch"
      ? copy.passwordMismatch
      : state?.error === "password-too-short"
        ? copy.passwordTooShort
        : state?.error === "check-pending"
          ? copy.checkPending
          : state?.error === "staff-session"
            ? ACCOUNT_COPY[language].messages["staff-session"].text
            : state?.error === "expired"
              ? copy.expired
              : state
                ? copy.unavailable
                : null
  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={(event) => {
        // Sent before the check has passed: the button waits, and the form
        // sends by itself once it does, with the passwords as typed.
        if (!new FormData(event.currentTarget).get("cf-turnstile-response") && !check.token()) {
          event.preventDefault()
          check.begin(() => form.current?.requestSubmit())
          return
        }
        onSubmit?.()
      }}
      className="flex flex-col text-left"
      noValidate
    >
      <FieldStack>
        <TaskTitle
          ref={headingRef}
          intro={
            <>
              {copy.passwordIntro}
              <br />
              {copy.signsInWith} <span className="kit-strong kit-num">{localMobile(phone)}</span>
            </>
          }
        >
          {copy.passwordTitle}
        </TaskTitle>
        <input type="hidden" name="attempt" value={attempt} />
        <input type="hidden" name="phone" value={phone} />
        <FieldGroup>
          <GuidedPasswordField
            id="self-confirm-password"
            name="password"
            label={copy.newPassword}
            autoComplete="new-password"
            minLength={MINIMUM_PASSWORD_LENGTH}
            required
            aria-describedby="self-confirm-rule"
          />
          <Hint id="self-confirm-rule" inset>
            {copy.passwordRule}
          </Hint>
        </FieldGroup>
        <GuidedPasswordField
          id="self-confirm-confirm"
          name="confirm"
          label={copy.confirmPassword}
          autoComplete="new-password"
          minLength={MINIMUM_PASSWORD_LENGTH}
          required
          aria-describedby="self-confirm-rule"
        />
        {message && (
          <NoticeBox role="alert" tone="info">
            {message}
          </NoticeBox>
        )}
      </FieldStack>
      {/* Out of the gap stack: the check's 12px shows only while it does (#273). */}
      <QuietCheck check={check} language={language} className="mt-3" />
      <ContinuePill type="submit" pending={waiting} disabled={waiting} className="mt-3">
        {waiting ? copy.saving : copy.setPassword}
      </ContinuePill>
    </form>
  )
}
