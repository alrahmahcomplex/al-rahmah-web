import { describe, expect, it } from "vitest"

import {
  WHATSAPP_TEXT_MAX_LENGTH,
  buildWhatsAppLink,
  pickWhatsAppNumber,
} from "@/lib/whatsapp"

// Invented numbers only.

describe("pickWhatsAppNumber", () => {
  it("picks the WhatsApp contact first", () => {
    expect(pickWhatsAppNumber({ whatsapp: "+255712345678", phone: "+255698765432" })).toEqual({
      channel: "whatsapp",
      digits: "255712345678",
    })
  })

  it("falls back to the direct phone when the WhatsApp contact isn't a Tanzanian mobile", () => {
    expect(pickWhatsAppNumber({ whatsapp: "+255223456789", phone: "+255698765432" })).toEqual({
      channel: "phone",
      digits: "255698765432",
    })
  })
})

describe("buildWhatsAppLink", () => {
  it("round-trips awkward characters and the emoji unchanged", () => {
    const text = "Mama O'Neil & Baba #1: 50% + 🎉\n*Hongera*"
    const link = buildWhatsAppLink(text, "255612345678")
    if (!link.ok) throw new Error("refused")
    const url = new URL(link.data)
    expect(url.origin + url.pathname).toBe("https://wa.me/255612345678")
    // A raw `+` would arrive as a space, and a raw `&` or `#` would cut the text.
    expect(link.data.split("?text=")[1]).not.toMatch(/[ +&#\n]/)
    expect(decodeURIComponent(link.data.split("?text=")[1])).toBe(text)
    expect(url.searchParams.get("text")).toBe(text)
  })

  it("refuses a link whose encoded URL is over the URL limit", () => {
    // `€` encodes to nine characters, so a text within the text limit can
    // still make a URL over the URL limit.
    const text = "€".repeat(WHATSAPP_TEXT_MAX_LENGTH)
    expect(text.length).toBe(WHATSAPP_TEXT_MAX_LENGTH)
    expect(buildWhatsAppLink(text, "255712345678")).toEqual({ ok: false, error: "too_long" })
    expect(buildWhatsAppLink(text)).toEqual({ ok: false, error: "too_long" })
  })

  it("refuses text with a lone surrogate instead of throwing", () => {
    // Half an emoji, as `.slice()` can leave one; encodeURIComponent throws on it.
    expect(buildWhatsAppLink("Hongera \uD83C", "255712345678")).toEqual({ ok: false, error: "invalid_text" })
  })
})
