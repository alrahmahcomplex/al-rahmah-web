"use client"

import { useId, useState } from "react"

import { Button, ButtonLink, ButtonRow, ChipButtons, CodeBlock, FieldHint, FieldLegend, focusSheetTitle, MessageBox, Note, toast } from "@/components/kit"
import { referralLink } from "@/lib/agent-registration"
import { tzs } from "@/lib/format"
import { STANDARD_INTERVIEW_FEE } from "@/lib/referral-link"
import type { PromoCode } from "@/lib/services/promo-codes"
import { buildWhatsAppLink, WHATSAPP_TOO_LONG } from "@/lib/whatsapp"

import { SHARE_KINDS, SHARE_LANGUAGES, shareMessage, withLink, type ShareKind, type ShareLanguage } from "./share-messages"

export const SHARE_HINT = "Send parents the link. The code fills itself in."
const COPY_FAILED = "Couldn’t copy. The text is selected: press Ctrl+C."

// The share view of a code's sheet: whether it is open, the message chosen,
// and staff's edits to each message (by kind, language, amount and last day). Edits last until
// the sheet closes; the sheet starts afresh each time it opens.
export function useShare(promo: PromoCode | null, origin: string | null) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ShareKind>("parent")
  const [language, setLanguage] = useState<ShareLanguage>("en")
  const [edits, setEdits] = useState<Partial<Record<string, string>>>({})
  // Only an Active code gives its amount, so only an Active code is shared.
  const link = promo && origin && promo.effectiveState === "active" ? referralLink(origin, promo.code) : null
  // An edit belongs to the amount and last day it was written for: a saved
  // change to either starts that message afresh, so it never offers an old fee.
  const key = `${kind}|${language}|${promo?.amount}|${promo?.endsOn}`
  const suggested = promo && link ? shareMessage({ kind, language, code: promo.code, link, amount: promo.amount, endsOn: promo.endsOn }) : ""
  const message = edits[key] ?? suggested
  return {
    link,
    // The share view shows only while the code can still be shared.
    open: open && link !== null,
    setOpen,
    kind,
    setKind,
    language,
    setLanguage,
    message,
    edited: message !== suggested,
    setMessage: (value: string) => setEdits((current) => ({ ...current, [key]: value })),
    reset: () => setEdits((current) => ({ ...current, [key]: undefined })),
  }
}

export type ShareState = ReturnType<typeof useShare>

export function ShareBody({ share, promo }: { share: ShareState; promo: PromoCode }) {
  const ids = useId()
  const link = share.link!
  const linkMissing = !share.message.includes(link)
  return (
    <div className="ag-stack">
      <CodeBlock label="Link for parents" copyValue={link} copyLabel="Copy link" copiedMessage="Link copied" copyFailedMessage={COPY_FAILED}>
        {link}
      </CodeBlock>
      <div className="ag-stack">
        <FieldLegend as="p">Message</FieldLegend>
        <ChipButtons align="start" label="Message" options={SHARE_KINDS} value={share.kind} onChange={(value) => share.setKind(value as ShareKind)} />
        <ChipButtons align="start" label="Language" options={SHARE_LANGUAGES} value={share.language} onChange={(value) => share.setLanguage(value as ShareLanguage)} />
      </div>
      <div className="ag-stack">
        <MessageBox
          id={`${ids}-message`}
          aria-label="Message to send"
          aria-describedby={`${ids}-message-help`}
          lang={share.language}
          value={share.message}
          onChange={share.setMessage}
          copyLabel="Copy message"
          copiedMessage="Message copied"
          copyFailedMessage={COPY_FAILED}
        />
        <div id={`${ids}-message-help`} className="ag-stack">
          {linkMissing && (
            <Note tone="wait" role="status">
              The link is missing. Without it, parents don’t get the discount.
            </Note>
          )}
          {linkMissing || share.edited ? (
            <ButtonRow>
              {linkMissing && (
                <Button variant="ghost" size="small" onClick={() => share.setMessage(withLink(share.message, link))}>
                  Put the link back
                </Button>
              )}
              {share.edited && (
                <Button variant="ghost" size="small" icon="reset" onClick={share.reset}>
                  Reset message
                </Button>
              )}
            </ButtonRow>
          ) : (
            <FieldHint>You can change the message before you send it.</FieldHint>
          )}
        </div>
      </div>
      <Note>
        Parents who open the link get the Admission form with {promo.code} filled in and the fee at {tzs(STANDARD_INTERVIEW_FEE - promo.amount)}. The code is remembered for 30
        days.
      </Note>
    </div>
  )
}

export function ShareButton({ share }: { share: ShareState }) {
  return (
    <Button
      size="wide"
      icon="link"
      onClick={(event) => {
        focusSheetTitle(event.currentTarget)
        share.setOpen(true)
      }}
    >
      Share promo code
    </Button>
  )
}

export function ShareFoot({ share }: { share: ShareState }) {
  // A message too long for a wa.me link is refused here, as Seats and Home do,
  // and the broken link is never in the address either.
  const whatsapp = buildWhatsAppLink(share.message)
  return (
    <>
      <ButtonLink
        href={whatsapp.ok ? whatsapp.data : "#"}
        target="_blank"
        rel="noopener noreferrer"
        size="wide"
        icon="chat"
        onClick={(event) => {
          if (whatsapp.ok) return
          event.preventDefault()
          if (whatsapp.error === "too_long") toast(WHATSAPP_TOO_LONG, { tone: "bad" })
        }}
      >
        Share on WhatsApp
      </ButtonLink>
      <Button
        variant="ghost"
        size="wide"
        onClick={(event) => {
          focusSheetTitle(event.currentTarget)
          share.setOpen(false)
        }}
      >
        Back
      </Button>
    </>
  )
}
