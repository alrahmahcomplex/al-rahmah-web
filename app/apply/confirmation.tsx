"use client"

import { useRef, type RefObject } from "react"

import { CallOffice, ChangeLink, Confetti, LiveCountPill, NoticeBox, OfferNote } from "@/components/guided-form"
import { ButtonLink, CopyResult, FinishedState, Note } from "@/components/kit"
import { formatCount, tzs } from "@/lib/format"
import { whatsAppShareHref } from "@/lib/whatsapp"

import type { FormCopy } from "./copy"

// The screen after a send, on the kit FinishedState: the finish mark and
// confetti, each student's Admission Number with Copy, the line naming the
// phone the numbers are texted to, the limited-time offer when a code
// brought the fee down, the office phone and "Fill in another form".

type Outcome = { fullName: string; admissionNumber: string }

export function Confirmation({
  copy,
  outcomes,
  alreadySent,
  smsTo,
  officePhone,
  headingRef,
  savedTotal,
  applications,
  onAgain,
}: {
  copy: FormCopy
  outcomes: Outcome[]
  alreadySent: "all" | "some" | null
  // The phone the Admission Numbers are being texted to, when they are.
  smsTo: string | null
  officePhone: string
  headingRef: RefObject<HTMLHeadingElement | null>
  // What the family saves across the form, or 0 with no discount: the offer
  // card shows only with one.
  savedTotal: number
  // The application count to state, already passed through
  // shownApplicationCount: null leaves its sentence out.
  applications: number | null
  onAgain: () => void
}) {
  const mark = useRef<HTMLSpanElement>(null)
  const offer = copy.doneOffer(outcomes.length)
  const lines = outcomes.map((child) => `${child.fullName}: ${child.admissionNumber}`).join("\n")

  return (
    <FinishedState
      className="py-2"
      title={copy.doneTitle}
      titleRef={headingRef}
      markRef={mark}
      hint={<span className="text-[15px] text-gf-ink-soft">{outcomes.length > 1 ? copy.keepNumbers : copy.keepNumber}</span>}
      resultsLook="stacked"
      rise
      results={outcomes.map((child) => ({
        label: (
          <>
            <span>{child.fullName}</span> · <span>{copy.admissionNumber}</span>
          </>
        ),
        value: child.admissionNumber,
        action: <CopyResult value={child.admissionNumber} label={copy.copy} copied={copy.copied} ariaLabel={`${copy.copy} ${child.admissionNumber}`} failed={copy.copyFailed} />,
      }))}
    >
      <Confetti originRef={mark} />

      {smsTo && (
        <NoticeBox icon="smscode" size="large" className="w-full">
          {copy.smsSending(outcomes.length).before}
          <b className="whitespace-nowrap">{smsTo}</b>
          {copy.smsSending(outcomes.length).after}
        </NoticeBox>
      )}

      {alreadySent && (
        <Note tone="wait" icon="alert" className="w-full text-left">
          {alreadySent === "all" ? copy.alreadySent : copy.alreadySentInPart}
        </Note>
      )}

      <ButtonLink href={whatsAppShareHref(copy.whatsappText(lines))} newTab variant="ghost" size="slim" icon="chat" wrap>
        {copy.whatsappSelf}
      </ButtonLink>

      {savedTotal > 0 && (
        <OfferNote centred title={copy.doneOfferTitle(tzs(savedTotal))}>
          {offer.lead} {applications !== null && <>{offer.count}</>}
          {applications !== null && <LiveCountPill bumpKey={applications}>{formatCount(applications)}</LiveCountPill>}
          {offer.after}
        </OfferNote>
      )}

      <CallOffice label={copy.call} phone={officePhone} />

      <div>
        <ChangeLink onClick={onAgain}>{copy.again}</ChangeLink>
      </div>
    </FinishedState>
  )
}
