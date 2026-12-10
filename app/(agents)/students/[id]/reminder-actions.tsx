"use client"

import { Button, ButtonLink, ButtonRow, copyWithToast } from "@/components/kit"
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
    <ButtonRow stack>
      <ButtonLink href={whatsAppShareHref(message)} newTab size="slim" icon="chat">
        {studentsCopy.openWhatsApp}
      </ButtonLink>
      <Button variant="ghost" size="slim" icon="copy" onClick={copySms}>
        {copy.copySms}
      </Button>
    </ButtonRow>
  )
}
