import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react"

import { prefersReducedMotion } from "./reduced-motion"

// Focus moves the screens make by hand (kit inventory #508, step 4).

/** Where to put the keyboard: a ref, or a function that finds the element. */
export type FocusTarget = RefObject<HTMLElement | null> | (() => HTMLElement | null | undefined)

const found = (target: FocusTarget) => (typeof target === "function" ? target() : target.current)

// A sheet sliding away keeps its parts on the page until it has gone.
const closing = (element: Element) => Boolean(element.closest("[role=dialog][data-ending-style], [role=dialog][data-closed]"))

// The keyboard is on the page or on the sheet itself, not on a part someone chose.
function fellOut(): boolean {
  const active = document.activeElement
  return !active || active === document.body || active.getAttribute("role") === "dialog"
}

/**
 * Moves the keyboard once this render has drawn the element. Inside a sheet,
 * a pressed button that goes sends the keyboard to the page, and the sheet
 * then focuses itself in a frame of its own: so a frame later the element
 * takes the keyboard back, but only if it fell there, never from a part the
 * person has moved to since, nor into a sheet that is closing. An element
 * not yet drawn on the first frame takes the keyboard on the second.
 */
function focusSettled(element: () => HTMLElement | null | undefined, options?: FocusOptions): void {
  requestAnimationFrame(() => {
    const first = element()
    const tried = Boolean(first && !closing(first))
    if (tried) first?.focus(options)
    requestAnimationFrame(() => {
      // Not drawn on the first frame (a render that came late): take it now.
      const shown = element()
      if (shown && document.activeElement !== shown && (!tried || fellOut()) && !closing(shown)) shown.focus(options)
    })
  })
}

/** Focuses the first of `targets` on the page, once this render has drawn it. */
export function focusNextFrame(...targets: FocusTarget[]): void {
  focusSettled(() => targets.map(found).find((element) => element?.isConnected))
}

/**
 * focusNextFrame without scrolling the page to the element: for a form that
 * brings the part into view itself (the Admission form's problem, after it
 * opens its question).
 */
export function focusNextFrameInPlace(...targets: FocusTarget[]): void {
  focusSettled(() => targets.map(found).find((element) => element?.isConnected), { preventScroll: true })
}

/**
 * A sheet's new step or result: the keyboard goes to the sheet's title once
 * the step has drawn, so a screen reader reads the new title and the next Tab
 * starts in the new step. `from` is anything inside the sheet, even a part
 * the step removes.
 */
export function focusSheetTitle(from: Element): void {
  const sheet = from.closest<HTMLElement>("[role=dialog]")
  focusSettled(() => {
    // A step that draws the sheet afresh replaces it: then the sheet open now.
    const open = sheet?.isConnected
      ? sheet
      : [...document.querySelectorAll<HTMLElement>("[role=dialog]:not([data-ending-style]):not([data-closed])")].at(-1)
    return open?.querySelector<HTMLElement>(".kit-sheet-title")
  })
}

/**
 * How long to wait before moving the keyboard into a part that folds open or
 * away: the fold's 300 ms and a little more, so the part has its full height.
 * None when motion is turned down, as the fold is then at once.
 */
export function afterFold(): number {
  return prefersReducedMotion() ? 0 : 330
}

/**
 * Scrolls the field's own scrolling part (a sheet's body) just enough to show
 * all of it: when it takes focus while half under the body's edge, or when
 * the focused field is pushed down by a list arriving above it. The page's
 * own `KeepFocusInView` keeps a field above a phone's keyboard; this is for
 * the edge of a part that scrolls inside the page.
 */
export function keepShowing(field: Element | null | undefined): void {
  field?.scrollIntoView({ block: "nearest", inline: "nearest" })
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keeps Tab inside `root`. Returns true when it moved focus. */
export function trapTab(event: KeyboardEvent | ReactKeyboardEvent, root: HTMLElement): boolean {
  if (event.key !== "Tab") return false
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("[hidden],[inert]"))
  if (items.length === 0) {
    event.preventDefault()
    return true
  }
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault()
    last.focus()
    return true
  }
  if (!event.shiftKey && (active === last || !root.contains(active))) {
    event.preventDefault()
    first.focus()
    return true
  }
  return false
}
