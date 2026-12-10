"use client"

import { useEffect, useRef, useState } from "react"
import { useFormStatus } from "react-dom"

import { continueToStudents, spendWelcome } from "@/app/discount-code/students/actions"
import { Button, ButtonLink, ButtonRow, CallOffice, CardStack, ChipButtons, CodeDisplay, copyWithToast, FinishedState, LinkBox, MessageText, Note, rainConfetti } from "@/components/kit"
import type { Language } from "@/lib/language"
import { whatsAppShareHref } from "@/lib/whatsapp"

import { DISCOUNT_COPY, STUDENTS_COPY } from "../copy"

export type MessageKind = "parent" | "group" | "short"

/**
 * Ready-made share message picker inside the /home Share card (#539,
 * prototype v5): every button here is outlined (`ghost`) because the full-width
 * WhatsApp CTA at the top of /home is the page's one orange button.
 */
export function HomeMessagePicker({
  language,
  link,
  messages,
}: {
  language: Language
  link: string
  messages: Record<MessageKind, string>
}) {
  const copy = STUDENTS_COPY[language]
  const share = DISCOUNT_COPY[language]
  const [kind, setKind] = useState<MessageKind>("parent")
  const text = messages[kind]

  async function copyValue(value: string, okMessage: string) {
    await copyWithToast(value, okMessage, share.copyFailed)
  }

  return (
    <CardStack>
      <ChipButtons
        align="start"
        label={copy.pickMessage}
        options={(["parent", "group", "short"] as const).map((value) => ({ value, label: copy.messages[value] }))}
        value={kind}
        onChange={(next) => setKind(next as MessageKind)}
      />
      <MessageText live>{text}</MessageText>
      <ButtonRow stack>
        <ButtonLink href={whatsAppShareHref(text)} newTab variant="ghost" size="slim" icon="chat">
          {share.share}
        </ButtonLink>
        <Button variant="ghost" size="slim" icon="copy" onClick={() => copyValue(text, copy.messageCopied)}>
          {copy.copyMessage}
        </Button>
        <Button variant="ghost" size="slim" icon="copy" onClick={() => copyValue(link, share.copied)}>
          {share.copy}
        </Button>
      </ButtonRow>
    </CardStack>
  )
}

/**
 * Waiting code screen (/home while code is Pending, #503 / #539), the kit
 * FinishedState: the finish mark on the first visit only, big dashed code,
 * referral link, orange Share on WhatsApp first, outlined Copy link
 * second, confirmation & mobile wait notes, and office phone.
 */
export function WaitingCodeView({
  language,
  code,
  link,
  shareText,
  officePhone,
  justJoined,
}: {
  language: Language
  code: string
  link: string | null
  shareText: string | null
  officePhone: string
  justJoined: boolean
}) {
  const share = DISCOUNT_COPY[language]
  const markRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!justJoined) return
    rainConfetti(markRef.current)
    void spendWelcome()
  }, [justJoined])

  async function copyLink() {
    if (!link) return
    await copyWithToast(link, share.copied, share.copyFailed)
  }

  return (
    <FinishedState title={share.doneTitle} level={1} mark={justJoined ? undefined : "none"} markRef={markRef}>
      <CodeDisplay>{code}</CodeDisplay>
      {link && shareText && (
        <>
          <LinkBox label={share.linkLabel}>{link}</LinkBox>
          <ButtonRow stack>
            <ButtonLink href={whatsAppShareHref(shareText)} newTab size="wide" icon="chat">
              {share.share}
            </ButtonLink>
            <Button variant="ghost" size="wide" icon="copy" onClick={copyLink}>
              {share.copy}
            </Button>
          </ButtonRow>
        </>
      )}
      <Note tone="wait">{share.confirmNote}</Note>
      <Note>{share.mobileWaitNote}</Note>
      <OfficeCallLine language={language} officePhone={officePhone} />
    </FinishedState>
  )
}

function ContinueButton({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" size="wide" chevron pending={pending}>
      {label}
    </Button>
  )
}

/**
 * One-time welcome greeting after setting a password (#497 state 4, #539).
 */
export function WelcomeFinishView({
  language,
  selfConfirmed,
  officePhone,
}: {
  language: Language
  selfConfirmed: boolean
  officePhone: string
}) {
  const copy = STUDENTS_COPY[language]
  const share = DISCOUNT_COPY[language]
  const markRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    rainConfetti(markRef.current)
  }, [])

  return (
    <FinishedState title={selfConfirmed ? copy.ready : copy.approved} hint={copy.signedInNote} level={1} markRef={markRef}>
      <form action={continueToStudents}>
        <ContinueButton label={share.seeStudents} />
      </form>
      <OfficeCallLine language={language} officePhone={officePhone} />
    </FinishedState>
  )
}

export function OfficeCallLine({ language, officePhone }: { language: Language; officePhone: string }) {
  return <CallOffice label={DISCOUNT_COPY[language].call} phone={officePhone} />
}
