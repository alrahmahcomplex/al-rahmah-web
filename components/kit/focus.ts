import type { RefObject } from "react"

// Focus moves the screens make by hand (kit inventory #508, step 4).

/** Focuses `ref` on the next frame, once the element this render draws is on the page. */
export function focusNextFrame(ref: RefObject<HTMLElement | null>): void {
  requestAnimationFrame(() => ref.current?.focus())
}

/**
 * A sheet's new step or result: the keyboard goes to the sheet's title once
 * the step has drawn, so a screen reader reads it and the next Tab starts in
 * the new step. `from` is anything inside the sheet, even a part the step removes.
 */
export function focusSheetTitle(from: Element): void {
  // The sheet is found now, while `from` is on the page; the title once the step has drawn.
  const sheet = from.closest<HTMLElement>("[role=dialog]")
  requestAnimationFrame(() => sheet?.querySelector<HTMLElement>(".kit-sheet-title")?.focus())
}
