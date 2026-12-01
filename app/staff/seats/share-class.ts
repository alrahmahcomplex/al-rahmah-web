"use client"

import { buildWhatsAppLink } from "@/lib/whatsapp"

// Sharing the Class picture (#581; the lead's call): on a phone, the
// system share sheet with the picture and the message, so the person picks
// WhatsApp and the chat. On a computer a website can't hand WhatsApp a
// picture: the picture is copied (or saved where the browser can't copy an
// image) and WhatsApp opens with the message typed, for the person to paste
// the picture into the chat they pick. No chat is chosen for them.

export type ShareOutcome = "shared" | "cancelled" | "copied" | "saved" | "too_long"

function onPhone(file: File, text: string): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || !window.matchMedia("(pointer: coarse)").matches) return false
  try {
    return navigator.canShare({ files: [file], text })
  } catch {
    return false
  }
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function shareClassPicture({ picture, fileName, message }: { picture: Blob; fileName: string; message: string }): Promise<ShareOutcome> {
  const file = new File([picture], fileName, { type: "image/png" })
  if (onPhone(file, message)) {
    try {
      await navigator.share({ files: [file], text: message })
      return "shared"
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled"
      throw error
    }
  }
  // A message too long for a WhatsApp link is refused before anything is
  // copied, so the person shortens it and nothing is half done.
  const link = buildWhatsAppLink(message)
  if (!link.ok) return "too_long"
  // The copy comes first: opening WhatsApp moves the focus away, and a
  // page out of focus may not write to the clipboard. The picture is
  // already made, so the copy is quick and the click still allows the tab.
  let outcome: ShareOutcome = "copied"
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })])
  } catch {
    save(picture, fileName)
    outcome = "saved"
  }
  window.open(link.data, "_blank", "noopener,noreferrer")
  return outcome
}
