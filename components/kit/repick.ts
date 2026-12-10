import { prefersReducedMotion } from "./reduced-motion"

// Kit inventory #508, step 4.

/**
 * How long a picked answer shows before the form moves on: 0.24 s, and none
 * for people who turned motion down. Every form that moves on by itself waits this.
 */
export function answerPause(): number {
  return prefersReducedMotion() ? 0 : 240
}

/**
 * How long a form says it is clearing before it starts again: 0.46 s, after
 * Yes, clear the form. Register students' Start over, and its demo on the
 * design site.
 */
export const START_OVER_WAIT = 460

/**
 * How long a saved guided task waits before its Finished screen: 0.95 s, so
 * the last group's cheer plays first (GuidedTask). Register students, and
 * its demo on the design site.
 */
export const FINISH_WAIT = 950

/**
 * A radio group's handler that answers when the chosen option is pressed
 * again after Change: a click, tap, Space or Enter on the option already
 * checked fires no change event. Put it on the group's wrapper as both
 * onClick and onKeyDown.
 */
export function answerAgain(saved: string | undefined, onPick: (value: string) => void) {
  return (event: { target: EventTarget; type?: string; key?: string; preventDefault?: () => void }) => {
    const input = event.target as HTMLInputElement
    if (input.type !== "radio" || !input.checked || input.value !== saved) return
    if (event.type === "keydown") {
      if (event.key !== " " && event.key !== "Enter") return
      // Space would also click it, and answer twice.
      event.preventDefault?.()
    }
    onPick(input.value)
  }
}
