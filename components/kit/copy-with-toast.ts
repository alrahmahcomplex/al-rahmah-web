import { copyText } from "@/lib/clipboard"

import { toast } from "./toast"

// Selects what a refused copy was for, so the person can copy it by hand: a
// box's text, or everything inside any other element.
export function selectToCopy(target: Element | null | undefined) {
  if (!target) return
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    target.focus()
    target.select()
    return
  }
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.selectNodeContents(target)
  selection.removeAllRanges()
  selection.addRange(range)
}

// Copies `text` and says so in a toast: `copied` in green, or `failed` in red
// when the browser refuses, with `select` (the text on screen, when there is
// one) selected to copy by hand. True when it copied, for callers with a next step.
export async function copyWithToast(text: string, copied: string, failed: string, select?: Element | null): Promise<boolean> {
  const done = await copyText(text)
  if (done) toast(copied, { tone: "good" })
  else {
    selectToCopy(select)
    toast(failed, { tone: "bad" })
  }
  return done
}
