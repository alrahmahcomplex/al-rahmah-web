### Inputs
- **Pill field:** 52px, thin Indigo Line, Paper, 17px Geist, centred text, orange caret, 20px padding (48px with a field icon, which sits 18px in, Rahmah Indigo). Focus: solid indigo outline and a 4px indigo ring at 12%. Invalid (`aria-invalid="true"`): Alert Red outline and a 4px red ring at 10%, with an error line under the field. The error line folds open, has `role="alert"` and says what to do.
- **Left-aligned fields** (`alignStart`): for long free text and the search field.
- **Compact field:** 44px, 15px.
- **Code box** (`code`, or `width="code"` at most 12rem): every code box is monospace capitals with a little letter-spacing; the grey words stay in ordinary letters. 44px, or 52px where the form's boxes are 52px (Edit agent's named box). Its line under it is a `FieldHint inset`: 12.5px, 20px in, Ink when it names what the code found, red when it refuses. Promo codes keeps the hint as it is and puts a refusal under it in the red error line (`FieldError`), read out at once. Promo codes, Add Marketing Agent, Edit agent and the applicant record's Referral code.
- **A name in capitals** (`caps`): a previous school's name. Shown in capitals with a little letter-spacing, saved in capitals; the grey words stay in ordinary letters.
- **A previous school** (`SchoolFields` with `useSchoolFields`): the name in capitals, Private or Public under "Is it a private or a public school?", the region type-ahead with the `pin` icon, and the country type-ahead (flags) folding open under it when the region is Outside Tanzania. The Family sheet and the applicant record show them together in 44px boxes; Check in asks them one at a time in 52px boxes (`guided`). The form around them keeps its own error line, buttons and Not known yet. `check()` says what is missing first: the name (two letters), Private or Public, the region, then the country. Another school or a new region abroad needs its country picked, the saved one again included; Private or Public alone keeps the country on file.
- **A tick that saves at once is a Switch.** A tick box waits for a Save button. A value chosen with a Switch, such as the prior sibling, goes under its words in 14.5px Ink, lined up with them (`SwitchValue`).
- **A form switched off as a whole** (`LockedFields dim`, a `fieldset` with `kit-dim`) dims once to 0.7; its buttons fade with it, not again.
- **A form's fields stack 12px apart** (`FieldStack`; `as="form"` when the stack is the form). On a card a form is at most 36rem wide (`narrow`); in a sheet it takes the sheet's width. The applicant record's forms, Export applicants, the Discounts page's refusal and the Sibling review's refusal; the father's name row and the previous school row under Student keep 12px between their value and its editor. A sheet's other parts (a note, a name pair, the choice, a review's facts) stack in the sheet itself, 14px apart; a card's parts in its `CardStack`, 14px apart, at most 36rem with `narrow` (the School fee card). Short lines that read as one block, such as a file's name over its summary chips, sit 2px apart (`TextLines`, Import applicants). Two boxes that share a row sit 8px apart, each as wide as the other (`FieldPair`); with `collapse` they go one under another under 640px, 12px apart (Staff and roles' Invite someone). In a centred card, `start` keeps a stack's words at the start (the Discount code self-confirm's password form).
- **A box with a button beside it** (`FieldWithButton`): the box takes the room, the button 8px from it and centred on it; under 380px the button drops below. The Admission form's Discount code and Staff and roles' New role.
- **A field and the lines under it sit 6px apart** (`FieldGroup`): its hint, its error, the status line its save shows. In a `FieldStack` the groups are 12px apart. `as="form"` when the one field is the whole form (the sibling proof note). Every staff field that sits apart from its neighbours with lines under it: the applicant record, Export applicants, Marketing Agents, Promo codes, WhatsApp groups, Seats and Delete records.
- **Top-bar search:** 40px. It rests on Lavender Chrome and turns Paper on focus. A 17px search icon 14px in, 40px left padding. It searches the whole staff app (Top bar parts).
- **Labelled search bar:** Home's check-in bar is the labelled search bar (`LabelledSearchBar`): 56px and round, its name left of a thin line, one small button at the right end. It lights up while it holds focus; on a phone only the icon stays.

**No label above a box** (owner 30 Nov and 2 Dec 2026, prototype 8Povri4VxwVSqr4uLFoiRb v3)
- No visible label sits above or beside a box, anywhere. Text boxes, long text, choice lists, dates, amounts and search are all boxes.
- **Plain box, the default.** The label's words become the box's grey words (`placeholder`). They go when you type.
- The box keeps its size, alignment and look.
- It keeps a real name: `aria-label` with the label's full words, or a visually hidden `<label>`.
- The help line and the red error line stay under the box, with their `aria-describedby`.
- **Words.** Use the label's words. Shorten them where the box is too narrow: "Discount code (optional)", then "Discount code", then "Code".
- "(optional)" stays in the words, unless the help line already starts with "Optional.".
- A label that is a question ("Why is it refused?") becomes the grey words as it is.
- **A unit stays inside the box.** An amount shows a quiet "TZS" at its start and the grey word "Amount" (`Field unit`). A score shows "%" at its end.
- **Phone, WhatsApp and email boxes carry their icon** at the start (`Field icon`): `phone`, `chat`, `mail`. Every such box, so they match.
- **Named box, only where a number or a date opens already filled** (`NamedField`, or a date's `label`). Icon and one short name at the left, the value in the middle.
- **A date on a phone shows alone.** At 520px and under, a named date hides its icon and name and looks like the plain date box. While it is empty, its name is the grey words, not "DD/MM/YYYY". Wider, it is the named box. The name still names the box at every width.
- **A choice list or filter that opens filled on a person or a year** uses the Select's `prefix`: the quiet name, then the value.
- A choice list that opens empty, or holds a value that says what it is, is a plain box. Its `placeholder` is the label's words.
- **Boxes in columns** (`FieldTable`, the fee schedule): one heading for each column, the row's name at the start of the row.
- On a phone the row's name sits above its boxes. Short names, such as the instalments, stay on the line.
- **Not a box, no change:** a question above choice tiles, radios, tick boxes or a switch; the question title at the top of a guided form's step (`QuestionTitle`); the "Father's name" heading above the name boxes.

**Named field** (`NamedField`, owner 26 Nov 2026)
- The pill field, with its icon and a short name inside the box on the left.
- The name: 13.5px Geist 600, Slate Quiet, 46px in. The indigo icon: 20px in.
- The name stays when the box holds a value; a placeholder can’t. So a Change sheet or an Edit sheet, whose boxes start filled, uses this field.
- A number or a date stays centred, with 100px either side for the name.
- Words (`words`, #666): a name, a mobile or an email start after the name, 128px in (116px on a phone), so a long one fits on a phone. Edit agent's boxes use it.
- The name is one short word (Label, Seats) and is the field’s real `<label>`.
- Hints and errors stay under the box.
- `size="compact"` makes it 44px, to sit beside 44px boxes. The Seats sheets keep the 52px box.
- A `unit` ("%") sits quiet at the box's end, 20px in.

**Locked field** (`NamedField locked`, #666)
- A box that can't change: Lavender Chrome fill, a Lavender Mist line, the value in Ink Soft, the kit's lock icon 18px from the end at 55%.
- The reason sits under the box, 12.5px Slate Quiet, 20px in: "3 applicants carry this code, so it stays."
- It stays in the keyboard's path and is read-only, so a screen reader reaches it and hears the reason.

**Named date** (`DateField` and `DateTimeField` with `label`, owner 2 Dec 2026)
- The named field's icon and name at the left of the date box. The date is centred in the room left. The calendar button stays at the end.
- At 520px and under, the icon and name are hidden from view. The box looks like the plain date box.
- At 520px and under, an empty named date shows its name ("From", "Ends on") as the grey words in place of "DD/MM/YYYY": the placeholder's font, size, colour and place. It goes as soon as a character is typed or a day is picked, like any placeholder. A screen reader hears the name once, from the label.
- The name is the date's real `<label>` at every width. With a time, it names the pair too.

**Boxes in columns** (`FieldTable`, the fee schedule, owner 2 Dec 2026)
- A heading over each column: 12.5px Geist 600, Slate Quiet, centred.
- The row's name at its start: 14px Geist 600, Slate Ink.
- Rows are 8px apart; boxes 12px apart.
- It is a table to screen readers. Each box is named by its row and its column ("Nursery Day").
- Amounts in it are right-aligned (`alignEnd`). A share keeps its "%" at the box's end.
- On a phone the row's name sits above its boxes. `shortNames` keeps short names on the line.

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
- A message the person can't change is `MessageText`: a Lavender Whisper block, 18px corners, 14px × 16px padding, 14.5px/1.5 ink, its line breaks kept, scrolling inside past 24rem. A message taller than that takes keyboard focus with the focus ring, so the keyboard can scroll it; with a `label` it is a region of that name. The Discount code app's share and reminder messages (with their Share and Copy buttons under it), and the record's WhatsApp invitation, result message and SMS.
- **Words to read out, or a ready message under its label** (`ReadOut`): "Read this to each family:" or "SMS to 0712 345 123" in Small, then the words in the `MessageText` block, 6px down. Switch a code back on, Change an agent's discount, and the messages in Home's Activity log sheets.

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

**Note box**
- A note that may run to a few sentences is the TextArea, three lines tall, never a one-line Field: Check in's note for the Admissions Manager.

**Select that fits its words** (`Select fit`)
- A Select as wide as its value, 8px between the value and the chevron and 12px after it: Home's chart year.

**Year box** (`YearPicker`)
- To open a year: a compact box 8rem wide, the year centred in even figures, and a small ghost Open year 10px after it on the same line.
- It goes in a GET form, so Enter in the box opens the year too. An error goes under the row as a FieldError. WhatsApp groups and Fee schedule use it.

**Hint line and choice name** (`FieldHint`, `FieldLegend`)
- A hint is 12.5px Slate Quiet at 1.4, no margin, under what it explains, and the field's `aria-describedby` names it. Every hint is this one: no screen keeps its own copy. The space above it is the form's gap. On a tinted box it takes the box's `--kit-quiet`. Under a code box it is `inset` (20px in) and may be `tone="ink"` or `tone="bad"`.
- A group of choices is named by 13px Geist 600 Ink, the `legend` of `ChoiceTiles`. Asked as a question in quiet words over a pair of choices (Family's sheets, the record's father's school), it is `look="quiet"`, 14px Slate Quiet; a sheet's own question over its choices (Seats' stream sheets) is `look="question"`, Exo 800 italic 17px Indigo. A group of fields with a heading's weight, such as the Fee schedule's Annual school fees, Instalments and Deposit, is a section whose title is its `legend` (`Section legend`): a Lavender Mist line between groups, the fields under the title in their own `FieldStack` or `FieldGroup`, or one field on its own. The same 13px 600 Ink names one field above it where the box has no name inside (`FieldLegend as="label"`, Delete records' Reason and typed name).

**Live name line** (`LiveName`)
- Under name boxes, the whole name as it is typed: 13.5px Ink Soft words, the name 600 Ink with its letters 0.02em apart. Empty, it keeps its line of room. One look on Register students and the Family page's Change the name.

**Two names side by side** (`NamePair`)
- Two names to compare, each 15px under a 13px Ink Soft label, in a 0.75px Indigo outline with 20px corners and a dashed line between. Register students and the applicant record use the same part.

**A file to pick** (`FilePicker`)
- In a sheet, one large dashed area takes the file (`look="area"`): 20px corners, an upload icon, "Choose a file" and the kinds it takes under it. Once a file is picked the line is whole and Indigo, with a tick, the file’s name and how many rows it holds. A file that can’t be used (`refused`) leaves the area asking for a file again, and the page says why. The Import sheet uses it.
