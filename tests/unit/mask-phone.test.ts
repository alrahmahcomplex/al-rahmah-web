import { describe, expect, it } from "vitest"

import { maskPhone } from "@/lib/mask-phone"

describe("maskPhone", () => {
  it("shows the first two and last three digits of a stored number", () => {
    expect(maskPhone("+255712345214")).toBe("07•• ••• 214")
    expect(maskPhone("+255654321098")).toBe("06•• ••• 098")
  })

  it("refuses anything but +255 and nine digits", () => {
    expect(maskPhone("0712345214")).toBeNull()
    expect(maskPhone("+25571234521")).toBeNull()
    expect(maskPhone("+2557123452145")).toBeNull()
    expect(maskPhone("+254712345214")).toBeNull()
    expect(maskPhone("")).toBeNull()
  })
})
