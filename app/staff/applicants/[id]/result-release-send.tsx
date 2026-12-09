"use client"

import { useRef, useState, useTransition, type ReactNode, type RefObject } from "react"

import { Button, Note, selectToCopy, Sheet, StatusLine, toast } from "@/components/kit"
import { copyText } from "@/lib/clipboard"
import { spacedPhone } from "@/lib/format"
import { openBlankTab, sendTab } from "@/lib/new-tab"
import { orLost } from "@/lib/save"

import { sendResultByBeem, sendResultBySms, sendResultByWhatsApp } from "./result-release-actions"
import { BEEM_NOT_SENT, beemLimitText, type ReleaseRefusal } from "./result-release-outcome"

const LOST_REQUEST: ReleaseRefusal = {
  status: "refused",
  message: "Sending could not be confirmed. Check your connection, reload the page and see whether it shows as sent.",
}

type Channel = "whatsapp" | "sms" | "beem"

type Outcome =
  | { status: "whatsapp"; blockedLink: string | null }
  | { status: "sms"; text: string; phone: string; note: string | null }
  | { status: "sent"; line: string }
  | { status: "not_sent" }
  | { status: "limit"; dailyBudget: number }
  | ReleaseRefusal

// The SMS the app sends through Beem, shown before it goes.
export type BeemSms = {
  text: string
  // The direct phone as +255…, checked again when the SMS goes.
  phone: string
  // The direct phone, spaced as staff read it.
  to: string
  // "229 characters · 2 SMS".
  size: string
}

// The Result release section's send buttons. Each send records a release.
//
// With `beem` (decision 3 A, 2026-12-02), Send result by SMS sends the SMS
// shown above it through Beem, and Also send through WhatsApp sits beside it
// when a number can take a WhatsApp link. The release is recorded only once
// Beem takes the SMS. One that didn't go records nothing and offers Try again
// or Copy the text instead; once today's SMS are used up, it offers WhatsApp
// or the copied text. Once WhatsApp has opened, Send result by SMS stays, for
// a family that doesn't use WhatsApp. While one channel sends, the others
// wait. The SMS goes only to the phone shown; one changed since is refused.
//
// Without it (the direct phone isn't a Tanzanian mobile, or the names make
// the SMS too long for the app to send), it is as before: Send through
// WhatsApp with Send SMS instead beside it, or Send SMS alone. Send SMS
// records the release and only then shows the text and the number, each
// with a Copy button, for staff to send from the office phone.
//
// Send through WhatsApp opens its tab inside the click, so no pop-up blocker
// stops it; the tab is pointed at the wa.me link once the release is
// recorded, and closed if the release is refused. If the browser blocked the
// tab anyway, the link shows here to open by hand.
//
// Once the result has been sent, every button first asks staff to confirm,
// saying when, how and by whom it last went. Only Send again records a
// release; cancelling does nothing. Each send says how many releases the page
// showed, and is refused if someone sent the result since.
export function SendResult({
  leadId,
  interviewId,
  smsNote,
  seenReleases,
  repeat,
  whatsappPreview,
  whatsapp = whatsappPreview !== undefined,
  beem,
}: {
  leadId: string
  interviewId: string
  smsNote: string | null
  // How many releases of this interview the page shows.
  seenReleases: number
  // What the confirmation says about the last release, once there is one.
  repeat: string | null
  // The WhatsApp message and number, when WhatsApp is offered without Beem.
  whatsappPreview?: ReactNode
  // Whether WhatsApp is offered.
  whatsapp?: boolean
  beem?: BeemSms
}) {
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [sending, setSending] = useState<Channel | null>(null)
  const [pending, startTransition] = useTransition()
  // The channel the confirmation is for. It outlives the dialog's closing,
  // so the button's label doesn't change while the dialog fades out.
  const [confirming, setConfirming] = useState<Channel>("whatsapp")
  const [asking, setAsking] = useState(false)

  function ask(channel: Channel) {
    if (repeat === null) {
      send(channel)
      return
    }
    setConfirming(channel)
    setAsking(true)
  }

  function sendAgain() {
    // A second click while the dialog fades out sends nothing more.
    if (!asking) return
    setAsking(false)
    send(confirming)
  }

  function send(channel: Channel) {
    if (channel === "whatsapp") sendWhatsApp()
    else if (channel === "sms") sendSms()
    else sendBeem()
  }

  function sendWhatsApp() {
    const tab = openBlankTab()
    setOutcome(null)
    setSending("whatsapp")
    startTransition(async () => {
      const result = await orLost(() => sendResultByWhatsApp(leadId, interviewId, seenReleases), LOST_REQUEST)
      if (result.status === "released") {
        const opened = sendTab(tab, result.link)
        setOutcome({ status: "whatsapp", blockedLink: opened ? null : result.link })
      } else {
        tab?.close()
        setOutcome(result)
      }
    })
  }

  function sendSms() {
    setOutcome(null)
    setSending("sms")
    startTransition(async () => {
      const result = await orLost(() => sendResultBySms(leadId, interviewId, seenReleases), LOST_REQUEST)
      setOutcome(result.status === "released" ? { ...result, status: "sms" } : result)
    })
  }

  function sendBeem() {
    setOutcome(null)
    setSending("beem")
    startTransition(async () => {
      const result = await orLost(() => sendResultByBeem(leadId, interviewId, seenReleases, beem?.text ?? "", beem?.phone ?? ""), LOST_REQUEST)
      setOutcome(result)
    })
  }

  const busy = (channel: Channel) => pending && sending === channel
  // While one channel sends, the others wait, so a first release never goes
  // two ways at once without the repeat-send question.
  const held = (channel: Channel) => (pending && sending !== channel) || undefined
  const whatsappSent = outcome?.status === "whatsapp" && (
    <StatusLine tone="good">
      {outcome.blockedLink ? (
        <>
          Recorded as sent. The browser blocked the WhatsApp tab:{" "}
          <a href={outcome.blockedLink} target="_blank" rel="noopener noreferrer" className="lr-link">
            open WhatsApp
          </a>{" "}
          and press send there.
        </>
      ) : (
        "Recorded as sent. WhatsApp opened in a new tab: press send there."
      )}
    </StatusLine>
  )
  const copied = outcome?.status === "sms" && <SmsToSend text={outcome.text} phone={outcome.phone} note={outcome.note} />
  const refused = outcome?.status === "refused" && (
    <Note tone="bad" role="alert">
      {outcome.message}
    </Note>
  )
  const sheet = (
    <Sheet
      open={asking}
      onOpenChange={setAsking}
      title="Send the result again?"
      hint={repeat}
      closeLabel="Close"
      foot={
        <>
          <Button size="wide" onClick={sendAgain} aria-disabled={pending || undefined}>
            {confirming === "whatsapp" ? "Send again through WhatsApp" : "Send again by SMS"}
          </Button>
          <Button variant="ghost" size="wide" onClick={() => setAsking(false)}>
            Don&apos;t send
          </Button>
        </>
      }
    >
      {null}
    </Sheet>
  )

  if (beem) {
    const copyInstead = (
      <Button variant="ghost" size="small" icon="copy" onClick={() => ask("sms")} pending={busy("sms")} aria-disabled={held("sms")}>
        {busy("sms") ? "Recording…" : "Copy the text instead"}
      </Button>
    )
    const alsoWhatsApp = (label: string, variant?: "ghost") =>
      whatsapp && (
        <Button variant={variant} size="small" icon="chat" onClick={() => ask("whatsapp")} pending={busy("whatsapp")} aria-disabled={held("whatsapp")}>
          {busy("whatsapp") ? "Opening WhatsApp…" : label}
        </Button>
      )

    let body: ReactNode
    if (outcome?.status === "sent") {
      body = (
        <>
          <Note tone="good" role="status">
            {outcome.line}
          </Note>
          <div className="lr-acts">
            {alsoWhatsApp("Also send through WhatsApp", "ghost")}
            <Button variant="ghost" size="small" onClick={() => ask("beem")} pending={busy("beem")} aria-disabled={held("beem")}>
              Send again
            </Button>
          </div>
        </>
      )
    } else if (outcome?.status === "not_sent") {
      body = (
        <>
          <Note tone="bad" role="alert">
            {BEEM_NOT_SENT}
          </Note>
          <div className="lr-acts">
            {/* Nothing was recorded, so trying again asks nothing more. */}
            <Button size="small" icon="reset" onClick={() => send("beem")} pending={busy("beem")} aria-disabled={held("beem")}>
              Try again
            </Button>
            {copyInstead}
          </div>
        </>
      )
    } else if (outcome?.status === "limit") {
      body = (
        <>
          <Note tone="wait" role="alert">
            {beemLimitText(outcome.dailyBudget, whatsapp)}
          </Note>
          <div className="lr-acts">
            {alsoWhatsApp("Send through WhatsApp")}
            {copyInstead}
          </div>
        </>
      )
    } else if (outcome?.status === "sms") {
      body = null
    } else {
      body = (
        <>
          <div role="group" aria-label="SMS text" className="lr-quote">
            {beem.text}
          </div>
          <p className="kit-quiet flex flex-wrap gap-x-3">
            <span>
              To <b className="font-medium">{beem.to}</b>
            </span>
            <span>{beem.size}</span>
          </p>
          <div className="lr-acts">
            <Button size="small" icon="smscode" onClick={() => ask("beem")} pending={busy("beem")} aria-disabled={held("beem")}>
              {busy("beem") ? "Sending…" : "Send result by SMS"}
            </Button>
            {/* Once WhatsApp has opened, the SMS stays, in case the family
                doesn't use WhatsApp; it asks before sending again. */}
            {outcome?.status !== "whatsapp" && alsoWhatsApp("Also send through WhatsApp", "ghost")}
          </div>
        </>
      )
    }

    return (
      <div className="kit-card-stack">
        {body}
        {whatsappSent}
        {copied}
        {refused}
        {sheet}
      </div>
    )
  }

  const sentBySms = outcome?.status === "sms"

  return (
    <div className="kit-card-stack">
      {whatsappPreview !== undefined &&
        (sentBySms ? <p className="kit-quiet">Sent by SMS instead of WhatsApp.</p> : whatsappPreview)}
      <div className="lr-acts">
        {whatsapp && (
          <Button variant="ghost" size="small" onClick={() => ask("whatsapp")} pending={pending}>
            {busy("whatsapp") ? "Opening WhatsApp…" : "Send through WhatsApp"}
          </Button>
        )}
        <Button variant="ghost" size="small" onClick={() => ask("sms")} pending={pending}>
          {busy("sms") ? "Recording…" : whatsapp ? "Send SMS instead" : "Send SMS"}
        </Button>
      </div>
      {whatsappSent}
      {smsNote && !sentBySms && <StatusLine tone="wait">{smsNote}</StatusLine>}
      {copied}
      {refused}
      {sheet}
    </div>
  )
}

function SmsToSend({ text, phone, note }: { text: string; phone: string; note: string | null }) {
  const numberRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  return (
    <div className="kit-card-stack">
      <StatusLine tone="good">
        Recorded as sent. Send this text from the office phone.
      </StatusLine>
      <div className="flex flex-wrap items-center gap-2">
        <p className="kit-text">
          To{" "}
          <span ref={numberRef} className="font-medium">
            {spacedPhone(phone)}
          </span>
        </p>
        <CopyButton label="Copy number" value={phone} shown={numberRef} />
      </div>
      <div ref={textRef} role="group" aria-label="SMS text" className="lr-quote">
        {text}
      </div>
      {note && <StatusLine tone="wait">{note}</StatusLine>}
      <div>
        <CopyButton label="Copy text" value={text} shown={textRef} />
      </div>
    </div>
  )
}

// A refused copy says so in a red toast and selects the text on screen, to copy by hand.
function CopyButton({ label, value, shown }: { label: string; value: string; shown: RefObject<HTMLElement | null> }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (await copyText(value)) return setCopied(true)
    setCopied(false)
    selectToCopy(shown.current)
    toast("Could not copy. Select it and copy by hand.", { tone: "bad" })
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="ghost" size="small" icon={copied ? "check" : undefined} onClick={copy}>
        {label}
      </Button>
      <span aria-live="polite" className="kit-quiet">
        {copied ? "Copied" : ""}
      </span>
    </span>
  )
}
