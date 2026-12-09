// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"

import { afterFold, focusSheetTitle } from "@/components/kit/focus"
import { answerAgain, answerPause } from "@/components/kit/repick"
import { selectToCopy } from "@/components/kit/copy-with-toast"

// The behaviours #508 step 4 made one rule each.

function radio(value: string, checked: boolean) {
  const input = document.createElement("input")
  input.type = "radio"
  input.value = value
  input.checked = checked
  return input
}

function motion(reduced: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches: reduced }) as unknown as typeof window.matchMedia
}

afterEach(() => {
  document.body.innerHTML = ""
  document.documentElement.classList.remove("rm")
})

describe("answerAgain", () => {
  it("answers a click on the saved answer, and nothing else", () => {
    const onPick = vi.fn()
    const handler = answerAgain("Girl", onPick)
    handler({ target: radio("Girl", true), type: "click" })
    handler({ target: radio("Boy", true), type: "click" })
    handler({ target: radio("Girl", false), type: "click" })
    expect(onPick.mock.calls).toEqual([["Girl"]])
  })

  it("answers Space or Enter on the saved answer, so Space doesn't click it too", () => {
    const onPick = vi.fn()
    const handler = answerAgain("Day", onPick)
    for (const key of [" ", "Enter", "ArrowDown", "Tab"]) {
      const preventDefault = vi.fn()
      handler({ target: radio("Day", true), type: "keydown", key, preventDefault })
      expect(preventDefault).toHaveBeenCalledTimes(key === " " || key === "Enter" ? 1 : 0)
    }
    expect(onPick).toHaveBeenCalledTimes(2)
  })
})

describe("one pause for every form", () => {
  it("waits 0.24 s after a pick and 330 ms for a fold, and nothing when motion is turned down", () => {
    motion(false)
    expect(answerPause()).toBe(240)
    expect(afterFold()).toBe(330)
    motion(true)
    expect(answerPause()).toBe(0)
    expect(afterFold()).toBe(0)
  })
})

describe("selectToCopy", () => {
  it("selects a box's text, or everything inside any other element", () => {
    const box = document.createElement("textarea")
    box.value = "Assalaam alaikum"
    const line = document.createElement("p")
    line.textContent = "AR-27-0142"
    document.body.append(box, line)
    selectToCopy(box)
    expect(document.activeElement).toBe(box)
    expect(box.selectionStart).toBe(0)
    expect(box.selectionEnd).toBe(box.value.length)
    selectToCopy(line)
    expect(window.getSelection()?.toString()).toBe("AR-27-0142")
    expect(() => selectToCopy(null)).not.toThrow()
  })
})

describe("focusSheetTitle", () => {
  // Frames run by hand: the first draws the step, the second is after the sheet's own.
  function frames() {
    const queue: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => queue.push(callback))
    return () => queue.splice(0).forEach((callback) => callback(0))
  }

  function sheet() {
    document.body.innerHTML = `<div role="dialog" tabindex="-1"><h2 class="kit-sheet-title" tabindex="-1">Check before saving</h2><button>Pressed</button><button>Other</button></div>`
    const [dialog, title, pressed, other] = ["[role=dialog]", "h2", "button", "button:last-child"].map((selector) => document.querySelector<HTMLElement>(selector)!)
    return { dialog, title, pressed, other }
  }

  afterEach(() => vi.unstubAllGlobals())

  it("focuses the title once the step has drawn, not before", () => {
    const next = frames()
    const { title, pressed } = sheet()
    pressed.focus()
    focusSheetTitle(pressed)
    expect(document.activeElement).toBe(pressed)
    next()
    expect(document.activeElement).toBe(title)
  })

  it("takes the keyboard back when the sheet focused itself", () => {
    const next = frames()
    const { dialog, title, pressed } = sheet()
    focusSheetTitle(pressed)
    next()
    dialog.focus()
    next()
    expect(document.activeElement).toBe(title)
  })

  it("leaves the keyboard on a part the person moved to, and out of a closing sheet", () => {
    const next = frames()
    const { dialog, pressed, other } = sheet()
    focusSheetTitle(pressed)
    next()
    other.focus()
    next()
    expect(document.activeElement).toBe(other)

    focusSheetTitle(pressed)
    dialog.setAttribute("data-ending-style", "")
    next()
    expect(document.activeElement).toBe(other)
  })
})
