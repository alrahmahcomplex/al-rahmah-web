### Guided form
- The Admission form asks one question at a time through `components/guided-form/`. So do the staff flows the prototype shows as guided: registering students and check-in.
- Small edits on a record (a fee, the father's name, the previous school) stay inline editors inside the record's sheet, as the prototype shows.
- The README of `components/guided-form/` documents the props.
- **Country lists** (`TypeAheadField flags`): each country starts with its flag. The box shows the picked country's flag, or a globe until one is picked.
- **Continue:** a wide Go button ending in ›.
- **Finished:** see States.

**Progress bar**
- A sticky row on top of the task card.
- Left: Back, or Start over in its place on the first question. Both 44px round, with set 1 icons that light up on hover: Start over's arrow head turns orange, Back only tints.
- Then groups of 6px chips, one chip per step, each group led by its number in Exo italic.
- When a group finishes: its chips close into one bar, a light runs through it, a green tick lands on its end, and the number cheers, throws small bubbles and turns Sunrise Deep (after 820ms in the React `ProgressBar`, which staff pages reuse).
- Right: an outlined section chip names the group. It hides under 380px.

**Questions**
- The open question is centred, its title the kit TaskTitle as an h2 (the Question style). A grey hint under it is the title's own (`QuestionTitle hint`), in the kit's quiet text: 8px under the title, over boxes or inside a choice question's legend alike. A note in the form is the kit Note. Below it, boxes follow at the step's 16px and choice tiles at the legend's 14px. A question whose answer takes several parts names them as one group (`StepGroup`), still 16px apart (the class question).
- A box with its hint lines and red line is a `FieldGroup` (6px). The red line is the kit `FieldError`, read out as soon as it shows.
- Answering folds the card into a summary row (`SummaryRow`): a 28px Lavender Whisper dot with an indigo tick on the left.
- The stacked look (`stacked`, approved 25 Nov 2026) is used by the Admission form, Register students, Check-in and the kit demo.
- Stacked, top line: the question's label (13px, Slate Quiet), with `ChangeLink small` (13px regular, underlined, indigo) aligned right.
- Stacked, underneath: the answer across the full width (16px, 600, Slate Ink, or regular Slate Soft for `none` answers), with an optional `sub` line (13.5px, Slate Soft) below it.
- Forms not yet moved to `stacked` keep the two-column layout (#503): label on the left, right-aligned answer and link on the right, stacking where narrow.
- The folded rows are the review. There is no separate check page.
- **Joining-year band** (`YearBand`): over the class question on Register students and the Admission form. Lavender Whisper, the kit calendar icon, the year line in Indigo Night with the year bold, Change Year on the right as a 44px text link. Under 380px it wraps, centred.
- Group titles sit between groups (`GuidedHead`, with an optional right-aligned `aside` link such as `+ Add Student`).
