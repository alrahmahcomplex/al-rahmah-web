// The shell's stage, the part of a staff page that scrolls (data-stage-scroll
// in components/kit/shell). Kit inventory #508, step 4.

/** Back to the top of the stage, as a list does when it turns a page. */
export function scrollStageToTop(): void {
  document.querySelector("[data-stage-scroll]")?.scrollTo({ top: 0 })
}

/**
 * Back to the top of the card that holds `from`, when the card's body
 * scrolls on its own, as Staff and roles does after a save so its result
 * shows. Anything inside the card's body works as `from`.
 */
export function scrollCardToTop(from: Element | null): void {
  const body = from?.closest(".kit-card-body")
  if (body) body.scrollTop = 0
}
