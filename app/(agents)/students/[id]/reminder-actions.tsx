"use client"

import { Icon } from "@/components/icons"
import { Button, copyWithToast } from "@/components/kit"
import type { Language } from "@/lib/language"
import { whatsAppShareHref } from "@/lib/whatsapp"

import { AGENTS_COPY, DISCOUNT_COPY, STUDENTS_COPY } from "../../copy"

/**
 * Reminder actions on /students/[id] (prototype v5, #539): orange Open
 * WhatsApp (no phone number; the agent picks the chat) and outlined Copy the
 * SMS message.
 */
export function StudentReminderActions({ language, message }: { language: Language; message: string }) {
  const copy = AGENTS_COPY[language]
  const studentsCopy = STUDENTS_COPY[language]
  const share = DISCOUNT_COPY[language]

  async function copySms() {
    await copyWithToast(message, copy.smsCopied, share.copyFailed)
  }

  return (
    <div className="ag-acts">
      <a href={whatsAppShareHref(message)} target="_blank" rel="noopener noreferrer" className="kit-btn kit-go kit-slim">
        <Icon name="chat" />
        <span>{studentsCopy.openWhatsApp}</span>
      </a>
      <Button variant="ghost" size="slim" icon="copy" onClick={copySms}>
        {copy.copySms}
      </Button>
    </div>
  )
}
