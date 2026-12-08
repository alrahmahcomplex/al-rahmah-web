// The shell's stage, the part of a staff page that scrolls (data-stage-scroll
// in app/staff/_new-shell). Kit inventory #508, step 4.

/** Back to the top of the stage, as a list does when it turns a page. */
export function scrollStageToTop(): void {
  document.querySelector("[data-stage-scroll]")?.scrollTo({ top: 0 })
}
