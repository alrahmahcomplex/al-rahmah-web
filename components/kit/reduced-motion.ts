/** True when the visitor asked for less motion (OS setting or `html.rm`). */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false
  if (document.documentElement.classList.contains("rm")) return true
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}
