// Kit inventory #508, step 4.

/**
 * A radio group's click handler that answers when the chosen option is
 * pressed again after Change: a click on the option already checked fires
 * no change event. Put it on the group's wrapper.
 */
export function answerAgain(saved: string | undefined, onPick: (value: string) => void) {
  return (event: { target: EventTarget }) => {
    const input = event.target as HTMLInputElement
    if (input.type === "radio" && input.checked && input.value === saved) onPick(input.value)
  }
}
