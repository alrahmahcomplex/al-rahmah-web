### Sheets, focus and timing
- Open a form, keep a sheet's row, move focus and count down with the shared helpers. Do not write these in a screen.
- `useOpenWithToday(loadToday)` from the kit opens a form in place of its button, dated today in Tanzania as the server sees it. The button reads Opening… while `opening`. `unopened` is true when the ask failed. The button's words and the failure line stay in the screen.
- `useFreshOpen(today)` from the kit starts a sheet's form afresh each time it opens. `start()` dates it at the later of the server's today and the browser's today, so a page left open past midnight offers the days the database accepts. `opening` is the form's key. `laterDay(a, b)` from `lib/school-calendar.ts` is that later day.
- `useLastShown(value)` from the kit keeps a side sheet's row on show while the sheet slides out.
- `focusNextFrame(ref)` from the kit focuses an element the same render draws, such as the Refuse button that Back brings back.
- `answerAgain(saved, onPick)` from the kit answers a radio group when the chosen option is pressed again after Change. Put it on the group's wrapper.
- `useCountdown(sentAt, seconds)` from the kit counts down to Send again. `formatSeconds(left)` from `lib/format.ts` writes it as "0:42".
- `prefersReducedMotion()` from the kit is true for the system's reduced motion setting or the page's own (`html.rm`).
