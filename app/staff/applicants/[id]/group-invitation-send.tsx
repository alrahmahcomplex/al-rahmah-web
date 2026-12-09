"use client"

import { useState, useTransition } from "react"

import { Button, Note, StatusLine, toast } from "@/components/kit"
import { copyText } from "@/lib/clipboard"
import { openBlankTab, sendTab } from "@/lib/new-tab"
import { orLost } from "@/lib/save"

import { sendInvitation } from "./group-invitation-actions"
import type { InvitationOutcome } from "./group-invitation-outcome"

const LOST_REQUEST: InvitationOutcome = {
  status: "refused",
  message: "Sending could not be confirmed. Check your connection, reload the page and see whether it shows as sent.",
}

// The invitation isn't on screen to select, so the red toast says what happened and to try again.
const COPY_FAILED = "The invitation could not be copied, so nothing was recorded. Try again."

type Props = { leadId: string; year: number; url: string; message: string }

// Send WhatsApp group invitation. The tab opens inside the click, so no
// pop-up blocker stops it; it is pointed at the wa.me link once the send is
// recorded, and closed if it is refused. If the browser blocked the tab
// anyway, the link shows here to open by hand.
export function SendGroupInvitation({ leadId, year, url }: Omit<Props, "message">) {
  const [outcome, setOutcome] = useState<InvitationOutcome | null>(null)
  const [blockedLink, setBlockedLink] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function send() {
    const tab = openBlankTab()
    setOutcome(null)
    setBlockedLink(null)
    startTransition(async () => {
      const result: InvitationOutcome = await orLost(() => sendInvitation(leadId, "link", year, url), LOST_REQUEST)
      if (result.status === "sent" && result.link) {
        if (!sendTab(tab, result.link)) setBlockedLink(result.link)
      } else {
        tab?.close()
      }
      setOutcome(result)
    })
  }

  return (
    <div className="kit-card-stack">
      <div>
        <Button variant="ghost" size="small" onClick={send} pending={pending}>
          {pending ? "Opening WhatsApp…" : "Send WhatsApp group invitation"}
        </Button>
      </div>
      {outcome?.status === "sent" && (
        <StatusLine tone="good">
          {blockedLink ? (
            <>
              Recorded as sent. The browser blocked the WhatsApp tab:{" "}
              <a href={blockedLink} target="_blank" rel="noopener noreferrer" className="lr-link">
                open WhatsApp
              </a>{" "}
              and press send there.
            </>
          ) : (
            "Recorded as sent. WhatsApp opened in a new tab: press send there."
          )}
        </StatusLine>
      )}
      <Refusal outcome={outcome} />
    </div>
  )
}

// Copy the invitation, for a family with no number WhatsApp can take. The
// send is recorded only after the browser confirms the clipboard write.
export function CopyGroupInvitation({ leadId, year, url, message }: Props) {
  const [outcome, setOutcome] = useState<InvitationOutcome | null>(null)
  const [pending, startTransition] = useTransition()

  function copy() {
    setOutcome(null)
    startTransition(async () => {
      if (!(await copyText(message))) {
        toast(COPY_FAILED, { tone: "bad" })
        return
      }
      const result: InvitationOutcome = await orLost(() => sendInvitation(leadId, "copy", year, url), LOST_REQUEST)
      setOutcome(result)
    })
  }

  return (
    <div className="kit-card-stack">
      <div>
        <Button variant="ghost" size="small" onClick={copy} pending={pending}>
          {pending ? "Copying…" : "Copy invitation"}
        </Button>
      </div>
      {outcome?.status === "sent" && (
        <StatusLine tone="good">
          Copied and recorded as sent. Paste it into a message to the family.
        </StatusLine>
      )}
      <Refusal outcome={outcome} />
    </div>
  )
}

function Refusal({ outcome }: { outcome: InvitationOutcome | null }) {
  if (outcome?.status !== "refused") return null
  return (
    <Note tone="bad" role="alert">{outcome.message}</Note>
  )
}
