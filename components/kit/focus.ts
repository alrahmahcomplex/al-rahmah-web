import type { RefObject } from "react"

import { prefersReducedMotion } from "./reduced-motion"

// Focus moves the screens make by hand (kit inventory #508, step 4).

/**
 * Focuses the first of `refs` on the page, once this render has drawn it.
 * Inside a sheet, a pressed button that goes sends the keyboard to the page,
 * and the sheet then focuses itself in the next frame: the part takes the
 * keyboard back one frame later.
 */
export function focusNextFrame(...refs: RefObject<HTMLElement | null>[]): void {
  const first = () => refs.find((ref) => ref.current?.isConnected)?.current
  requestAnimationFrame(() => {
    first()?.focus()
    requestAnimationFrame(() => {
      const shown = first()
      if (shown && document.activeElement !== shown) shown.focus()
    })
  })
}

/**
 * A sheet's new step or result: the keyboard goes to the sheet's title once
 * the step has drawn, so a screen reader reads it and the next Tab starts in
 * the new step. `from` is anything inside the sheet, even a part the step removes.
 */
export function focusSheetTitle(from: Element): void {
  const sheet = from.closest<HTMLElement>("[role=dialog]")
  const title = () => {
    // A step that draws the sheet afresh replaces it: then the sheet open now.
    const open = sheet?.isConnected ? sheet : [...document.querySelectorAll<HTMLElement>("[role=dialog]")].at(-1)
    return open?.querySelector<HTMLElement>(".kit-sheet-title")
  }
  // Focus moves before `from` goes, so the dialog never sees focus fall to the page.
  title()?.focus()
  // A step that redraws the title loses it anyway: the dialog then focuses itself
  // in the next frame, so the title takes it back one frame later.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const shown = title()
      if (shown && document.activeElement !== shown) shown.focus()
    }),
  )
}

/**
 * How long to wait before moving the keyboard into a part that folds open or
 * away: the fold's 300 ms and a little more, so the part has its full height.
 * None when motion is turned down, as the fold is then at once.
 */
export function afterFold(): number {
  return prefersReducedMotion() ? 0 : 330
}
