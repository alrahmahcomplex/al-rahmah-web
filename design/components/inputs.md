### Inputs
- **Pill field:** 52px, thin Indigo Line, Paper, 17px Geist, centred text, orange caret, 20px padding (48px with a field icon, which sits 18px in, Rahmah Indigo). Focus: solid indigo outline and a 4px indigo ring at 12%. Invalid (`aria-invalid="true"`): Alert Red outline and a 4px red ring at 10%, with an error line under the field. The error line folds open, has `role="alert"` and says what to do.
- **Left-aligned fields** (`alignStart`): for long free text and the search field.
- **Compact field:** 44px, 15px.
- **Top-bar search:** 40px. It rests on Lavender Chrome and turns Paper on focus. A 17px search icon 14px in, 40px left padding. It searches the whole staff app (Top bar parts).
- **Labels:** every field has a label: the open question's title, a named field's name inside the box, or an `sr-only` label where the icon and placeholder carry the meaning.

**Named field** (`NamedField`, owner 26 Nov 2026)
- The pill field, with its icon and a short name inside the box on the left.
- The name: 13.5px Geist 600, Slate Quiet, 46px in. The indigo icon: 20px in.
- The name stays when the box holds a value; a placeholder can’t. So a Change sheet, whose boxes start filled, uses this field.
- What is typed stays centred, with 100px either side for the name.
- The name is one short word (Label, Seats) and is the field’s real `<label>`.
- Hints and errors stay under the box.

**Password field** (`PasswordField`, design site round, 27 Nov 2026)
- The pill field, with the lock icon at the start.
- A 36px round eye button inside its right end, Lavender Whisper on hover.
- Pressed (`aria-pressed="true"`), the password shows and the icon becomes `eye-off`.
- The button's name says what pressing does ("Show password", "Hide password").

**Message box** (`MessageBox`, Share promo code, 28 Nov 2026)
- A ready message to send, such as a Promo code's WhatsApp message.
- The text area is 16px on a phone and 15px from 861px. It grows with the text, so it never scrolls inside a sheet.
- The code block's 30px copy button sits 10px in from the top-right corner, on Paper with a thin line. 52px of right padding keeps the text from running under it.
- The person can change the message before sending it.
- Copying confirms with a toast. When the browser refuses the clipboard, the message is selected so it can be copied by hand.

**Choice list** (`Select`)
- The pill field as a button with a turning chevron. It opens its own list.
- The list's rows have the column lists' look, on every Select in the app (prototype XmeNSdGyrZk4HWkgc7nJnW v12). The next three lines are that look.
- Rows have 14px corners.
- Under the pointer and the keyboard, a row is Lavender Mist.
- The chosen row is Lavender Whisper with Indigo words (700) and an indigo tick, never a solid indigo fill.

**Confirmation number** (`ConfirmationNumber`, #503)
- Six 44 × 56 boxes, 16px corners, 8px apart (40 × 52 and 6px under 360px).
- Geist 600 24px tabular figures, orange caret, the field focus. A filled box gets the stronger line.
- One digit per box, then the next box takes focus. Backspace in an empty box goes back. The arrow keys move.
- Tapping a later box goes to the first empty one, so focus never skips ahead.
- It sends itself on the sixth digit, or on a paste or SMS autofill (`autocomplete="one-time-code"` on the first box), which spreads across the boxes.
- Right: the boxes turn green one by one, 70ms apart, then slide together into a 64px outline circle with a faint body. This is the same mark as a finished form (FinishMark): the Go Green circle draws first, then the tick from its left end.
- Wrong: red at once and a 420ms shake. Then the same outline circle in Alert Red on Red Tint, then the cross, one stroke after the other.
- No filled discs.
- The page puts a plain note under it with the next step.
- Under reduced motion the colours change and the finished mark shows at once, with no drawing.
- The group has an `sr-only` name. Each box is "Digit n of 6".
