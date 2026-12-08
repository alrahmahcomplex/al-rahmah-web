// Shared timing for concept C. The CSS custom properties in app/tokens.css
// carry the same numbers; JavaScript needs them for timeouts.

import { prefersReducedMotion } from "@/components/kit/reduced-motion"

export { prefersReducedMotion }

/** How long a card takes to fold or unfold, in ms (0 under reduced motion). */
export function foldMs(): number {
  return prefersReducedMotion() ? 0 : 300
}

/** A short buzz on phones that support it, skipped under reduced motion. */
export function buzz(): void {
  try {
    if (!prefersReducedMotion()) navigator.vibrate?.(25)
  } catch {
    // Some browsers throw when vibration is blocked; it is only a flourish.
  }
}
