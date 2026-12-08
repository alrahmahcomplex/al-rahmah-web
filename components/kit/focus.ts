import type { RefObject } from "react"

// Focus moves the screens make by hand (kit inventory #508, step 4).

/** Focuses `ref` on the next frame, once the element this render draws is on the page. */
export function focusNextFrame(ref: RefObject<HTMLElement | null>): void {
  requestAnimationFrame(() => ref.current?.focus())
}
