### Lists
- **List row:** 12px gap, 11px vertical padding, a 1px Lavender Mist line between rows (none above the first). An optional 36px Lavender Whisper disc with an 18px icon. The title in Row title style over a Caption. At the end: a chip, a small button, a count (`count`, Exo 800 italic 20px Rahmah Indigo) or a 16px indigo chevron; several things at the end sit 8px apart (`RowEnd`). A row that opens something is a link or button with Lavender Chrome on hover. A row whose end is a long button (`wrap`, Register for interview) puts the end under the caption under 600px, 48px in after a disc. A caption too long for one line cuts its first words short with an ellipsis and keeps the rest whole after them, or on the next line (`CaptionCut`, Discounts).
- **Table:** 14px Geist. Headings: 12px 600 Slate Quiet, padded 6px × 12px × 10px. Cells: padded 12px, with a 1px Lavender Mist top line. A row that opens a sheet is focusable, opens with Enter, and gets Lavender Chrome on hover. Money is right-aligned and never wraps. A total row is bold over a thin Indigo Line. Wide tables scroll sideways inside their card. A table with fixed widths pads its cells 14px each side; with eight columns or more, 10px (`compact`), so it fits a 1360px screen with the sidebar open. Rows may wait under a fold row at the end (`more`): a Disclosure's button over the whole row, such as "9 more fields match". A table of a few columns compared side by side may stack on a phone (`stack`): one block a row, its name on top in 600, each other cell under its column's words (`stackLabel`) in a 92px Slate Quiet column, 13.5px. A table inside a guided question keeps inside its column, and puts each `small` in a cell on a line of its own (`flush`, Register students' fees). A group's heading row and its subtotal row are 600, as a cell's bold words (`strongRow`, Reports' Seats in each stream: a class, its streams, then the class total).
- **Table figure:** a figure that needs attention in a table cell, such as no empty seat or children over the seats, is Red and bold. A cell with none shows "–".
- **Ticking rows** (`Table pick`, family SMS prototype KA76QVeYBjdbNQn6RD63t9, screen 5): a 48px first column with the tick box before each row that can be ticked; other rows have none. The heading's box ticks every such row on show, or clears them, and shows a white dash on indigo when only some are. A box never opens its row. A ticked row is on Lavender Whisper. A `most` caps how many tick at once; the other boxes turn off once it is reached.
- **Selection bar** (`SelectionBar`): over a table with ticked rows, under the toolbar. Lavender Whisper inside a thin indigo line, 20px corners. On the left what is ticked, its count bold in Indigo Night ("**3 selected** · about 6 SMS"); then the Small action and a ghost Clear. While the action works, it says how far it has got ("**Sending 2 of 6…** Keep this page open until it finishes.") over an 8px progress bar filling indigo on Lavender Mist, and offers nothing.
- **Key-value list:** a grid of `minmax(110px, 0.8fr) minmax(0, 1.4fr)`, 8px × 14px gaps, 14px. The key in Slate Quiet, the value 600. A reason line under a value is 12.5px Slate Quiet; a key may take its own 12.5px lines too (`keyReason`), such as the fee band under Annual fee. A Text link such as Edit or Change follows a value inside it, 6px after it (Father's full name, Boy or girl). Rows that carry on a list, each with its own editor (Father's full name, Previous school under Student), sit 8px apart as the list's own rows (`KeyValueRows`), 8px under the part above, the list or a note under it (`join` in a 14px stack). A value not there yet is `EmptyValue`, a quiet 400 Slate Quiet line ("Not recorded yet", or why, as "Not asked below STD 2"), never a tag; Missing and Not known yet are states and stay Tags.
- **Section:** inside a card or sheet. 14px padding, a 1px Lavender Mist line between sections, a Section title on top. A link or button may sit at the title's right on a 32px row (`actions`, the Sibling group in a sheet); the row stays when there is no link, so the list below doesn't move. A group of choices is a fieldset with the title as its legend (`legend`, Staff and roles). A quiet 12.5px line under the title says what the section does, 8px above what follows, and describes the section to a screen reader (`note`, Staff and roles' Manages the staff in). The title alone is `SectionTitle`, an h2 for a page's heading over its cards (Reports).
- **Filter pills:** 36px outlined pills with a 13px indigo label, in a row above a list, `aria-pressed`. Pressed: indigo with white Exo 700 italic. A count after the words (`count`) is in tabular figures. Two states of one list are two pills, as Re-applications' Unreviewed and Reviewed, never one button that flips.
- **Name cell** (`NameCell`): every table cell with a name over a quiet line. The name in 600 Ink, any tags after it on the same line, and under it, 2px down, a 12.5px 400 Slate Quiet line (the Admission Number, a mobile, a fee band's classes, a promo code's note). A link in that line stays a link: 600 Rahmah Indigo, underlined (Reopening requests' Admission Number). A closed row's name is Slate Soft. Used on Applicants, Interviews, Marketing Agents, an agent's students, Fee schedule, Audit, Promo codes, Reopening requests and Re-applications. A quiet line under any other cell's value is the same line (`CellNote`): Import applicants' reasons, the Re-application comparison's Typed as and Matches now.
- **Compact list** (`CompactList`, Marketing Agents and Promo codes): in a sheet, 13.5px lines over 12.5px quiet captions, in the Lists of rows' rows. Past 12rem it scrolls inside the sheet.
- **Plain list** (`PlainList`): short lines in a sheet or a card, 14px, 6px apart, in the colour around them, with no line between them. `indent` sets it 20px in; `bullets` adds a disc to each line. Not for rows a person picks or opens: those are a list of rows.
- **Typed beside on record** (`CompareGrid`, an email claim in a Marketing Agent's sheet): 13.5px, the row names in Slate Quiet in a 74px column, then the typed value and the value on record in 600, under 12px 600 quiet heads, 6px × 12px apart; a typed value that differs is Sunrise Deep, a value not on record a quiet None. Each attempt (`Attempt`) spaces its parts 10px apart; the next one starts 12px under a dashed Indigo Line.
- **Value as typed** (`TypedText`, Import agents' rows): a cell of an uploaded file in the mono face, in the line's own size, weight and colour; `spaces` keeps every space so extra ones show. A code is `CodeText`.
- **Import check rows** (`ReviewRows`, Import agents): one card a row, 10px apart, 20px corners, a 1.5px Indigo Line, 12px × 16px inside, 14px. The row in 600 and its tags, the reason, then each value as uploaded and as it will be saved, keys in Slate Quiet, and a 12.5px quiet line last. Changed since the check: Orange Tint inside a Sunrise Orange line.
- **Custodians** (`ContactBlock`, Family): the 16px user icon, the name in 600 Ink, "· relationship" in Slate Soft, and a 13px text link at the end; a 12.5px quiet line; the 16px phone icon and the numbers in 14px Slate Soft tabular figures. 3px between lines, 12px above and below, a Lavender Mist line between blocks and none under the card's title. Names under a quiet label (`ContactPeople`): "Brought on the visit by".
- **Total band** (`TotalBand`, Family): Chip Peach with its ink, 18px corners, 12px × 16px inside, 10px under the rows above. The label on the left, the amount on the right in 600 17px.
- **Waiting request** (`WaitingRequest`, the applicant's record): the Waiting tag beside a 14px line (600 when it names the request); who asked and when in 12.5px Slate Quiet; the note as written, its line breaks kept; then the buttons. 8px between them.
- **Payment rows** (`MoneyRow`, the applicant's record): the name in 600 with its tags 8px after it, a 12.5px quiet line under it, the amount at the end in 600 tabular figures with an action 4px under it. An amount that no longer counts is Slate Quiet and struck out. The trail of changes under it (`Trail`, also History): 12.5px Slate Quiet lines 4px apart, 12px in from a 1.5px Lavender Mist line, 8px down.
- **Follow-up row** (`CallRow`, Follow-ups): a list row whose name is a link covering the whole row, Lavender Chrome on hover, the disc and text at the top. After the name, its Admission Number in 12.5px 500 quiet figures and the status chip. Caption lines 3px apart; the date in 600 Ink with its tag; the note in Ink as written. At the end, at most 45% wide and right-aligned: the person in Ink over their number, a 32px-tall 600 indigo underlined `tel:` link above the row's link. Under 600px the person goes under the caption, 48px in. The rows sit in one of the Lists of rows (`CallList`); under a Section title such as Today, 12px down, with a 14px gap and a line between groups (`CallGroup`).
- **Seat call row** (`SeatRow`, Follow-ups' Orange seats and Lost seats): a plain list row, the name in 600 and its Admission Number in 12.5px 500 quiet figures over a caption. At the end the latest call's chip and a small ghost button, 8px × 12px apart; under 600px they go under the caption, from the left. A name that opens the record turns Rahmah Indigo and underlines on hover. How many a card holds goes after its title in the same quiet figures (`CardCount`).
- **Ranked list** (`RankedList`, Seats' streams): the place in Slate Quiet tabular figures in a 1.5rem column, the name as a 600 Ink link (underlined Rahmah Indigo on hover) over a 12.5px quiet line, an action at the end in 12.5px 600 Red, underlined, taking its own line under 640px. 4px × 12px gaps, in the Lists of rows' rows.
- **Moving lists** (`MoveList`, `BringList`, Seats' stream sheets), in the Lists of rows' rows: the children a change moves, 13.5px, with no box: place, name, then where they go in 600 Slate Soft after a 16px arrow, or "No seat yet" in Red; under 480px the destination goes under the name. Things that move up a step: from in Slate Quiet (at least 120px), the up arrow in Indigo, to in 600 Ink, a tag, a quiet line, and a note in 12.5px Sunrise Deep on its own line.
- **Rail beside a pane** (`RailCard`, Staff and roles): a filling card with the card's own padding (22px × 24px, 18px under 860px), its list scrolling inside it with the app's scrollbar; a Section title on top; a Lavender Mist line between rows. Under 768px the rows are a strip that scrolls sideways, each row 8px × 12px on one line.
- **Tick list** (`TickList`, Staff and roles): 14px, two columns from 640px, 4px × 16px apart. Each line: the box, then its name 8px after it, Slate Quiet while off, with Added or Removed after it once changed (`TickLabel`), and a 12.5px quiet line under it (`TickText`).
- **People in a list** (`PersonRow`, Staff and roles): the name in 600 14.5px with "(you)" in quiet 400, Slate Quiet once switched off; the email in 12.5px quiet under it; the status tag and small ghost buttons beside them, 6px apart; why a button is off in 12.5px quiet lines under the row. 12px above and below, a Lavender Mist line between people.
- **Day's log** (`LogList`, Home's Activity log): five columns, 56px Time, the 40px icon, Task (at least 170px), Details (twice Task's share) and a 190px end, 14px apart, under 12px 600 Slate Quiet names over a thin Lavender Mist line. Each row 10px inside with 14px corners, Lavender Chrome on hover; the whole row opens it, and the task's name is a real button. The time in 13px 600 Slate Soft figures; the icon in a 40px Lavender Whisper disc with a 1.5px Lavender Mist thread between discs; the name in 600 14.5px over a 12.5px quiet line; the details in 13.5px Slate Soft; at the end a small button, or who took the step in 12.5px 600 quiet after a tick. A 12px 600 quiet line across the columns over a thin Mist line may start a group, the thread stopping above it. Narrower than 714.5px of its own width the column names go and the details and the end move under the task; under 560px the end's button may wrap.
- **Search match:** the letters a search matched, in Orange Tint with Sunrise Deep text, 4px corners. Only what matched, never the whole name.
- **Date choice:** the Select's 44px pill with the calendar icon. It opens the month calendar, with Any date (text link) and Today (small ghost) at its foot. A picked day turns the pill Lavender Whisper with the indigo line. One day at a time. A last day (`max`) greys out the days after it: a log of what happened offers today and earlier. On a phone it is a 40px round white button with the calendar alone, like Filter, with a 44px tap area. A picked day shows only the orange dot. The button's name still says the day.
- **List foot:** under a long list. On the left: "Showing 1–50 of 142 interviews" in Slate Soft with the numbers in Ink. On the right: the page numbers. On a phone the words, then the page numbers under them, both centred. With a search or filter on, it counts the matches. No line above it, inside the card or under it. A list with no Rows chip says its count alone ("12 entries"). The rows on show ("1–50") sit in the Rows chip.
- **Page numbers under a card's rows** (`Pagination foot`): with no count beside them. `space` puts them 14px under the rows, on the left (Follow-ups). `rule` centres them under a Lavender Mist line, 6px under the rows and 14px above the numbers (Home's Activity log).
- **Page title count and trail:** a total may follow the page title in a pill of the title's height (32px, Paper, the strong Indigo Line, Exo 800 italic 17px). A record opened from a list may lead its title with that list's name as a link in the title's size, then a chevron: "Interviews › Amina Juma Mrisho". A page under another page does the same (`PageHeader trail`), never a link above the title: "All years › Fee schedule 2027". A record's status tags follow its title (`PageHeader tags`).
- **Page actions on the title's row** (prototype XscvDpZzbCKhQWiPZ8W8oD v2): a page header's actions sit on the title's row, on the right, even with a line of facts under the title. On a phone (under 720px) they come after that line.
- **Back beside the title** (`PageHeader back`, school split, prototype v6): the 40px Round button with the back arrow, left of the title (`BackButton`): back to the page you came from, or to the page's fallback when opened directly. No word, no line under the title.
- **Actions that stay** (`PageHeader actionsStay`, the Agents app): the actions stay right of the title at every width, the subtitle under both, and the header sits 18px above the page.
- **School tag** (`PageHeader school`): for someone who sees one school only, the Line tag with the school icon after the count, at the count pill's size: 32px (28px up to 860px), Paper, the strong Indigo Line, Geist 600 14px (13px), a 16px icon. "Primary school" or "Secondary school".
- **Sibling group rows** (`SiblingRows`): one line a child, "NAME · CLASS" then the status Tag, the fee Tag (Full fee in Line, Sibling 10% in ok) on the right. The child whose record this is sits on Lavender Chrome with the name in Rahmah Indigo; the others' names are underlined links. A child in the other school shows only "NAME · CLASS" on Lavender Chrome, with the padlock line under it. Under the rows, once, in Slate Quiet 12.5px: "Same father’s name: one full fee, 10% off the others." No reason line for each child.

**The standard list page** (Interviews, v0.187.0; Applicants)
- Every page with a table is built this way: the title with its count and the page's Small buttons on one line; the list toolbar outside the table card; the "Filtered by" line; the table with fixed widths, sortable and filterable column headings and sticky headings; a row opens the side sheet; the list foot.
- The page holds a whole enrollment year and searches, filters, sorts and pages it in the browser. The address holds the list, so it can be shared and Back works.

**List toolbar**
- One row above a long list, edge to edge with the table.
- Order: the search field, then any Select, the date choice and the 40px Filter button.
- The search field is the compact field with the search icon. It takes the room the others leave.
- A round 32px Clear shows once something is typed. Escape clears too.
- A Select may name itself inside its pill (`prefix`, Slate Quiet 13px, hidden on a phone) and add a quiet note to each choice in its open list (`hint`).
- The list changes on every letter typed. There is no Search button.
- The row is `ToolsRow`; the search is its first part. A list with pills alone (Re-applications) puts them in `ToolsRow` too, with no space of their own under them.
- On a phone the search takes the first line. The rest share one row under it, as wide as the search: the year's pill with its value alone, the chip picker taking the room left (so it keeps one size), the round date button and Filter.
- Chip picker on a phone: its name and value close together. Once something is picked, the value alone. At 380px and under it takes less inner room so the longest class name fits; at 360px and under, always the value alone.

**Filter row with Apply** (`FilterBar`, Audit)
- For a list whose filters send together: the boxes at the kit's 44px heights, aligned at their foot, 10px × 8px apart, and Apply with a round Clear at the end.
- No label above a box: dates carry their name inside, lists their quiet prefix.
- Each box takes room by its kind (`FilterField`): a date 260px and never narrower, a short list 170px or 190px, a record box 300px and growing more. The row wraps rather than squeeze a box.
- Under 640px two dates or two lists share a line, the record box takes its own, and the actions take a line with Apply filling it. At 520px and under a date may narrow to 180px.

**Rows chip** (`RowsChip`, prototype XmeNSdGyrZk4HWkgc7nJnW v13)
- It holds the rows on show ("1–50") in the list foot.
- It is the Select's 30px line chip. It opens "Rows per page" with 25, 50 and 100.
- A new size keeps the first row on screen in view.
- The address carries the size (`rows`). The computer remembers it for the next visit (the `staff-list-rows` cookie).

**Year chip** (`Select size="chip"`, agents' Home, 28 Nov 2026)
- A choice at a card's top right.
- Drawn as the 30px line chip (Paper, the thin indigo line, Indigo Geist 600 13px) with the turning chevron.
- Hover turns it Lavender Whisper. Open, it takes the indigo ring.
- Its list is the Select's own. It opens under the chip, aligned to its right edge, each year with a quiet count.
- A 44px tap area surrounds the chip.

**Sortable column heading**
- After a sortable name: two 10px chevrons, ˄ over ˅, at 30% while the column is not the sort.
- First press: lowest first (˄ full). Second: highest first (˅ full). Third: back to the page's own order.
- The column carries `aria-sort`.
- A name with a dotted underline opens that column's filter in a popover. An orange 6px dot follows the name while the filter is on.
- A name column sorts too: A to Z, then Z to A, then back to the page's own order. Every column filters as well (#666), the name with the tick-box value list.
- A filter with no sort section: the arrows sort, the name filters. Repeating values use chips or tick boxes, dates the calendar, everything else the tick-box value list.
- A number staff find by searching (an Admission Number) neither sorts nor filters.

**Tick-box value list** (`ValuePanel`, #666)
- A column's filter: every value in the column once, sorted (numbers by size, words A to Z), a tick box before each, Select all first.
- A search box on top once it holds more than 8: 36px, Lavender Chrome. With a search typed, Select all becomes Select all shown and ticks or clears only those.
- Rows 32px, the 18px tick box indigo with a white tick; Select all shows a white dash when only some are ticked.
- The list scrolls inside the popup, between the search box and the foot. The popup is 288px wide and never taller than the screen.
- Foot: the reset (every value shows again) and Done.

**Key facts strip** (`KeyFacts`, #666)
- Under a record page's title: up to four facts, each a 12.5px Slate Quiet name over its value, 15px 600.
- One row on a wide screen, 28px between facts with a thin Lavender Mist line. On a phone, two by two in a white box with 20px corners.
- A quiet word may follow a value ("Standard"); a fact not there yet is all quiet ("After approval"). A value may be a call link.
- One small action may come last, after any quiet word: the copy button 2px after a code, or Send invite after the Account tag.
- The rest of the record goes in the Details side sheet.

**Filter button with groups**
- The 40px round Filter button, with the orange dot while any filter is on.
- It opens a popover with each group under a 12.5px Slate Quiet name.
- One choice: rows with counts. The chosen row is Lavender Whisper with a check.
- Several choices: wrapping 32px chips, or tick-box rows.
- Foot: Clear filters and Done.
- A choice applies at once.
- A line under the toolbar says what is on ("Filtered by …"), with Clear filters (`FilterLine`): 13.5px Slate Soft, the filters in 600 Ink.
- A search's results go in the page title's line in the same words (`FilterLine as="span"`): "Results for **“asha”** · 3 · all years" and Show all, the searched words in 600 Ink (the agents' Students).

**Stopped step track** (`StepTrackStopped`)
- When a student's steps stopped (Declined), the step track gives way to the word in red, Exo 800 italic 22px, with why under it. It keeps that look straight under a card's title.

**Lists of rows** (`EntryList`, `EntryMeta`)
- Every list of rows is one ruled list: 11px above and below each row, a 1px Lavender Mist line between them, no box and no side inset. The first row starts at the top of the list and the last ends at its foot (no 11px above the first or below the last), so the card's own spacing frames it. A row that tints on hover (a link row, a Follow-up row) keeps its 11px inside the tint; the list pulls it out by 11px instead, so its words land in the same place and the tint spills into the card's space. Straight under a card's title or caption the list starts 12px down, as under a card's head; under a Section title, its own 8px.
- `EntryList` draws it, with 14px entries. The other row lists are built on it and keep only their own row layout: `ListRow`s in an `EntryList` (Discount requests, Fee schedule's years), `CallList`, `RankedList`, `MoveList`, `BringList` and `CompactList`. A list that scrolls keeps its scroll.
- **Dated entries:** an entry's date or time sits on its own 12.5px Slate Quiet line in tabular figures, never at the end of the sentence. Contacts, Earlier dates, payments and Staff and roles' history use it.

**Link box** (`LinkBox`)
- A saved link in full: a 13.5px 600 Slate Soft label, then the link 14px under it in 500 13.5px mono, Indigo Night on Lavender Whisper, 14px corners, wrapping anywhere.
- It only shows the link. A small ghost button with the link icon, beside the page's other actions, opens it. WhatsApp groups, the Discount code result and the agents' waiting code and profile use it.

**Two-line rows on a phone** (`Table stack="lines"`)
- At 640px and under, each row folds into two short lines: the `main` cell in 600 and a `side` value at the right on the first, the `sub` words and a `sub-side` value at the right on the second, both 12.5px. Every line but the main one is quiet 400 (a Tag keeps its own look), and a NameCell on the second line runs on as one line, its caption after " · ". The table reaches 6px past each side, unless it is `flush`. The headings stay for a screen reader. Audit uses it.
