"use client"

import { useEffect, type RefObject } from "react"

// Shift+S comes to the search box from anywhere the person is not typing
// (kit inventory #508, step 4). Used by the staff top bar search.

// Where Shift+S types a capital S instead of coming to the search.
const NOT_TYPING = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"])
function isTypingIn(element: Element | null): boolean {
  if (!element) return false
  if (element instanceof HTMLElement && element.isContentEditable) return true
  const tag = element.tagName
  if (tag === "TEXTAREA" || tag === "SELECT") return true
  return tag === "INPUT" && !NOT_TYPING.has((element as HTMLInputElement).type)
}

/** Whether a key press is the search's shortcut: Shift+S with no Ctrl, Meta or Alt, while not typing in a box. */
export function isSearchShortcut(event: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">, focused: Element | null): boolean {
  return event.key === "S" && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingIn(focused)
}

/** Shift+S, wherever the person is not typing, puts the keyboard in `input`. Give the box `aria-keyshortcuts="Shift+S"`. */
export function useSearchShortcut(input: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isSearchShortcut(event, document.activeElement)) return
      event.preventDefault()
      input.current?.focus()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [input])
}
