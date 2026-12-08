import { describe, expect, it } from "vitest"

import { renderGroupInvitation } from "@/lib/group-invitation"
import { buildWhatsAppLink, WHATSAPP_TEXT_MAX_LENGTH, WHATSAPP_URL_MAX_LENGTH } from "@/lib/whatsapp"

// An invented invite link of the length WhatsApp hands out: 22 characters.
const LINK = "https://chat.whatsapp.com/Hk3QmZ8rT2pL9wXc4VbN7a"

describe("the group invitation", () => {

  it("with a realistic link, stays within the text budget and the wa.me URL limit", () => {
    // WhatsApp's own query string makes the longest link staff are likely to paste.
    const rendered = renderGroupInvitation(2027, `${LINK}?mode=ems_copy_t`)
    if (!rendered.ok) throw new Error(rendered.error)
    expect(rendered.data.length).toBeLessThanOrEqual(WHATSAPP_TEXT_MAX_LENGTH)

    const link = buildWhatsAppLink(rendered.data, "255712345678")
    if (!link.ok) throw new Error(link.error)
    expect(link.data.length).toBeLessThanOrEqual(WHATSAPP_URL_MAX_LENGTH)
    expect(decodeURIComponent(new URL(link.data).searchParams.get("text") ?? "")).toBe(rendered.data)
    // The copy fallback has no number: the sender picks the chat.
    expect(buildWhatsAppLink(rendered.data).ok).toBe(true)
  })
})
