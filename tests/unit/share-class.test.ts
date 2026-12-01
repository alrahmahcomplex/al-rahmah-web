import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { shareClassPicture } from "@/app/staff/seats/share-class"

// Sharing the Class picture (#581): the share menu on a phone; on a
// computer the picture is copied (or saved) and WhatsApp opens with the
// message; a message too long for a WhatsApp link is refused first.

const picture = new Blob(["png"], { type: "image/png" })
const args = { picture, fileName: "std-1-a-2027.png", message: "Dear parents" }

let write: ReturnType<typeof vi.fn>
let open: ReturnType<typeof vi.fn>

beforeEach(() => {
  write = vi.fn().mockResolvedValue(undefined)
  open = vi.fn()
  vi.stubGlobal("ClipboardItem", class { constructor(public items: Record<string, Blob>) {} })
  Object.defineProperty(navigator, "clipboard", { value: { write }, configurable: true })
  vi.stubGlobal("open", open)
  window.open = open as unknown as typeof window.open
  window.matchMedia = ((query: string) => ({ matches: false, media: query })) as unknown as typeof window.matchMedia
})

afterEach(() => {
  vi.unstubAllGlobals()
  Object.defineProperty(navigator, "share", { value: undefined, configurable: true })
  Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true })
})

describe("shareClassPicture", () => {
  it("on a phone hands the picture and the message to the share menu", async () => {
    window.matchMedia = ((query: string) => ({ matches: query === "(pointer: coarse)" })) as unknown as typeof window.matchMedia
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "share", { value: share, configurable: true })
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true })
    expect(await shareClassPicture(args)).toBe("shared")
    expect(share).toHaveBeenCalledWith({ files: [expect.any(File)], text: "Dear parents" })
    expect(write).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  it("on a phone counts a closed share menu as cancelled", async () => {
    window.matchMedia = ((query: string) => ({ matches: query === "(pointer: coarse)" })) as unknown as typeof window.matchMedia
    Object.defineProperty(navigator, "share", { value: vi.fn().mockRejectedValue(new DOMException("closed", "AbortError")), configurable: true })
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true })
    expect(await shareClassPicture(args)).toBe("cancelled")
  })

  it("on a computer copies the picture, then opens WhatsApp with the message", async () => {
    expect(await shareClassPicture(args)).toBe("copied")
    expect(write).toHaveBeenCalledOnce()
    expect(open).toHaveBeenCalledWith("https://wa.me/?text=Dear%20parents", "_blank", "noopener,noreferrer")
    expect(write.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0])
  })

  it("saves the picture where the browser won't copy an image, and still opens WhatsApp", async () => {
    write.mockRejectedValue(new Error("no image clipboard"))
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    URL.createObjectURL = vi.fn(() => "blob:picture")
    URL.revokeObjectURL = vi.fn()
    expect(await shareClassPicture(args)).toBe("saved")
    expect(click).toHaveBeenCalledOnce()
    expect(open).toHaveBeenCalledOnce()
    click.mockRestore()
  })

  it("refuses a message too long for a WhatsApp link before copying anything", async () => {
    expect(await shareClassPicture({ ...args, message: "x".repeat(9000) })).toBe("too_long")
    expect(write).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })
})
