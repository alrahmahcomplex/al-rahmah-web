import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { formatCode } from "@/components/guided-form/typing"
import { isPromoCode } from "@/lib/discount-code-rules"
import { normalizeDiscountCode } from "@/lib/referral-link"
import { withoutBoxHyphen } from "@/lib/services/referral"

// #462: Promo codes in any format, agent codes exactly ABC-123.

// What a box shows after `text` is typed into it one key at a time.
function typeInto(format: (raw: string, previous: string) => string, text: string, start = ""): string {
  let shown = start
  for (const key of text) shown = format(shown + key, shown)
  return shown
}

// The codes the Admission form looks up for what its box shows: as shown,
// then without the box's hyphen.
function formLookups(shown: string): string[] {
  const code = normalizeDiscountCode(shown)
  if (!code) return []
  const plain = withoutBoxHyphen(code)
  return plain ? [code, plain] : [code]
}

describe("what can be a Promo code", () => {

  it.each([
    ["", "empty"],
    ["ABC--1", "three letters and two hyphens"],
    ["ABC--", "three letters and two hyphens"],
    ["1".repeat(16), "16 characters"],
    ["KODI€", "a symbol outside ! to ~"],
    ["SAVE 10", "a space"],
  ])("refuses %j (%s)", (code) => {
    expect(isPromoCode(code)).toBe(false)
  })
})

describe("every Promo code that can be created can be typed on the Admission form", () => {
  const promos = ["SAVE10", "KARIBU2026", "AS-135", "$AVE", "EID2026", "EID-2026", "ABC1X", "ABC-", "ABC-$", "A", "ABC" + "1".repeat(12), "ABC-" + "1".repeat(11), "ABCD-1"]

  it.each(promos)("%s, typed key by key in any case, is found", (promo) => {
    expect(isPromoCode(promo)).toBe(true)
    for (const typed of [promo, promo.toLowerCase()]) {
      expect(formLookups(typeInto(formatCode, typed))).toContain(promo)
      expect(formLookups(formatCode(typed))).toContain(promo)
    }
  })
})
