### Finished
- A finished task replaces its form with a task card.
- Its title takes focus when it replaces the form, so it is read out (`GuidedTask` does this; a `FinishedState` on its own uses `useFocusFinishedTitle`).
- In this order: the finish mark, a Question-style title that says what happened ("2 students registered"), a hint that says what to do next, the results (each Admission Number on a Lavender Whisper row with 20px corners), any notes, the next actions.
- A result that is not a success (a paused code, the moved notice) shows the icon disc (`IconDisc`, see Icons) with a featured icon in place of the mark (`mark`). A link that can't be used any more (the expired staff invite) shows the empty state's 150px line illustration instead (`picture`), its parts 16px apart as always. A waiting code seen again shows no mark (`mark="none"`), and a failure with nothing to name holds only its note and the office's number (no `title`).
- The finish mark is the live Admission form's: an 84px Green Tint circle whose 3px green line draws itself in 700ms, then a 5px tick drawn left to right in 420ms.
- The confetti bursts from it once the tick ends (see Confetti).
- Under reduced motion the mark is drawn at once.
- Inside a sheet, a save that keeps the sheet open shows `SuccessMark`: a check drawing itself in 420ms in a 64px Green Tint disc.
