// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { copyText } from "@/lib/clipboard"
import { downloadCsv, saveFile } from "@/lib/download"
import { openBlankTab, sendTab } from "@/lib/new-tab"
import { readTabItem, removeTabItem, writeTabItem } from "@/lib/tab-storage"
import { whatsAppShareHref } from "@/lib/whatsapp"

// The shared browser helpers (#508, step 4), which replaced a copy in each
// screen. Each case is what the copies did.

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("copyText", () => {
  it("is true when the browser copies, false when it refuses", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    await expect(copyText("abc")).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith("abc")
    writeText.mockRejectedValueOnce(new Error("denied"))
    await expect(copyText("abc")).resolves.toBe(false)
  })
})

describe("saveFile and downloadCsv", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    URL.createObjectURL = vi.fn(() => "blob:file")
    URL.revokeObjectURL = vi.fn()
  })

  it("clicks a link named for the file, then frees the address after the wait", () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("class.png")
      expect(this.href).toBe("blob:file")
      expect(this.isConnected).toBe(true)
    })
    saveFile(new Blob(["x"]), "class.png", 10_000)
    expect(click).toHaveBeenCalledTimes(1)
    expect(document.querySelector("a")).toBeNull()
    vi.advanceTimersByTime(9_999)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:file")
  })

  it("starts a CSV with the byte-order mark, for Excel", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    downloadCsv("refused.csv", "a,b")
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob
    expect(blob.type).toBe("text/csv;charset=utf-8")
    expect(new Uint8Array(await blob.arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]))
  })
})

describe("openBlankTab and sendTab", () => {
  it("opens an empty tab with no handle back, and points it at the link later", () => {
    const tab = { opener: {} as unknown, closed: false, location: { href: "" } }
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
    const opened = openBlankTab()
    expect(window.open).toHaveBeenCalledWith("", "_blank")
    expect(tab.opener).toBeNull()
    expect(sendTab(opened, "https://wa.me/255712345678")).toBe(true)
    expect(tab.location.href).toBe("https://wa.me/255712345678")
  })

  it("has nothing to point when the tab was blocked or closed", () => {
    vi.spyOn(window, "open").mockReturnValue(null)
    expect(openBlankTab()).toBeNull()
    expect(sendTab(null, "https://wa.me/")).toBe(false)
    const closed = { closed: true, location: { href: "" } } as unknown as Window
    expect(sendTab(closed, "https://wa.me/")).toBe(false)
    expect(closed.location.href).toBe("")
  })
})

describe("whatsAppShareHref", () => {
  it("encodes the text, so a + stays a +", () => {
    expect(whatsAppShareHref("Pay 1+1 & go")).toBe("https://wa.me/?text=Pay%201%2B1%20%26%20go")
  })
})

describe("tab storage", () => {
  beforeEach(() => sessionStorage.clear())

  it("writes, reads back through the parser, and removes", () => {
    writeTabItem("draft", () => "{\"a\":1}")
    expect(readTabItem("draft", (raw) => (raw ? (JSON.parse(raw) as { a: number }) : null))).toEqual({ a: 1 })
    writeTabItem("draft", () => null)
    expect(sessionStorage.getItem("draft")).toBeNull()
    writeTabItem("draft", () => "x")
    removeTabItem("draft")
    expect(sessionStorage.getItem("draft")).toBeNull()
  })

  it("reads nothing when the parser throws", () => {
    sessionStorage.setItem("draft", "not json")
    expect(readTabItem("draft", (raw) => JSON.parse(raw ?? "") as unknown)).toBeNull()
  })

  it("carries on when storage is blocked or full", () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new Error("blocked")
    })
    expect(readTabItem("draft", (raw) => raw)).toBeNull()
    expect(() => writeTabItem("draft", () => "x")).not.toThrow()
    expect(() => removeTabItem("draft")).not.toThrow()
    vi.restoreAllMocks()
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full")
    })
    expect(() => writeTabItem("draft", () => "x")).not.toThrow()
  })
})

describe("copyWithToast", () => {
  it("says copied in green, or failed in red, and gives whether it copied", async () => {
    const toast = vi.fn()
    vi.doMock("@/components/kit/toast", () => ({ toast }))
    const { copyWithToast } = await import("@/components/kit/copy-with-toast")
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    await expect(copyWithToast("abc", "Copied.", "Not copied.")).resolves.toBe(true)
    expect(toast).toHaveBeenLastCalledWith("Copied.", { tone: "good" })
    writeText.mockRejectedValueOnce(new Error("denied"))
    await expect(copyWithToast("abc", "Copied.", "Not copied.")).resolves.toBe(false)
    expect(toast).toHaveBeenLastCalledWith("Not copied.", { tone: "bad" })
    vi.doUnmock("@/components/kit/toast")
  })
})
