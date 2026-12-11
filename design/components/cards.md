### Cards
- **Card:** Paper, 24px corners, thin Indigo Line, the Card shadow, 22px × 24px padding (18px under 860px; 8px at the sides for a wide drawing that needs the width, `snug`, used on one screen: a stream page's classroom). Its title in the Card title style, with an optional caption under it.
- **Card head** (`CardHead`, #508 step 2): a card with actions opens with its head. The title and caption sit on the left, with the title 5px lower so it lines up with the 32px buttons. The actions sit top-right, 6px apart. On a phone they wrap under the title. 12px below the head comes the body. A card inside a section uses an h3 title. A title put away, as a retired role, is Slate Quiet (`quiet`). A line about the actions, such as why Retire role is off, runs across the head's full width under them in 12.5px Slate Quiet (`note`).
- **Card body** (`CardStack`): the card's parts stacked 14px apart, 12px under the title or head. When the body is a form, the form is the stack. `narrow` keeps it at most 36rem; `narrow="centre"` also centres it, for a page of one small card (the agents' app's waiting, welcome and switched-off cards). A card that is only that stack takes `Card stack` instead of a wrapper (the applicant record's cards, a student on the Family page); a title on it is the stack's first part, 14px above the next. A card holding a long timeline takes `Card reading`, at most 48rem wide (an applicant's History).
- **Card around a log** (`Card log`): 20px × 22px × 16px inside at every width, for a log of rows and its page numbers. Used on one screen: Home's Activity log.
- **Task card:** Paper, 40px corners, no outline, the Indigo lift, 30px × 28px padding (32px corners and 24px × 18px padding up to 860px). One per page.
- **Inset box:** an outlined box inside a card for one item on its own (the current interview): 20px corners, the 1.5px Indigo Line, 14px × 16px padding. A box that waits on staff takes the wait note's tint, no line (`InsetBox tone="wait"`). A box on a Lavender tint takes `tone="whisper"`, `"chrome"` or `"mist"`: the tint, no line, and its quiet text in Quiet on tint. Two cases shown side by side, such as the design site's Back, centre their parts and words (`centred`).
- **Sticky card foot:** an ordinary card's actions can stick to the bottom of the page's scroll, stretched to its edges, Paper over a Mist line (`CardStickyFoot`, Import agents).

**Filling card and save bar** (`Card fill`, `SaveBar`, Roles save once, 28 Nov 2026)
- For a screen where people change many things and then save once.
- A filling card takes the height it is given and scrolls its content inside, 22px × 24px padding (18px up to 860px).
- The app's 4.5px scrollbar sits just outside its right edge, in place of the browser's (The staff shell, Outside scrollbar).
- While its content scrolls, Tab stops on it once, so the arrow keys can scroll it. It then shows the sheet body's ring: 3px, inset, in the focus ring colour, following the card's corners, and straight along a foot. A click shows no ring, and a card that fits is skipped.
- While something differs from what's saved, the save bar is the card's `foot`.
- The save bar: the card's bottom edge on Paper, a Mist line above it and a soft upward Indigo shadow, 12px × 24px padding (12px × 18px up to 860px).
- It holds the alert icon in Dark Orange and "3 changes not saved" (Geist 600 14px, Ink), then a Small ghost Undo changes and a Small orange Save changes ("Saving…" while it runs).
- Up to 520px the two buttons share the full width.
- It rises 14px and fades in over 420ms.
- The card's content scrolls above it, so it never covers a field and nothing scrolls behind it.
- A changed box gets an Added (green) or Removed (red) Tag.
- The page asks before it is left with changes.
- A page puts such a card in a block marked `data-stage-fill`, which takes the stage's height (The staff shell).

**Student in the other school** (`OtherSchoolCard`, school split, prototype v6)
- A Family page card for a child in a school the viewer can't see. It sits below the viewer's own students.
- Lavender Chrome, a dashed strong Indigo Line, no shadow.
- A 40px avatar on Lavender Mist, then "NAME · CLASS" on one line: the name in Exo 800 italic 18px Rahmah Indigo, the class in Geist 600 15px Ink, no "Class" label.
- Under it, the padlock line: a 16px lock icon and "In the primary school. Only the name and class show here." in Slate Soft 13.5px.

**Access request** (`AccessRequestCard`, school split, prototype v6)
- At the top of the asker's role on Staff and roles, for the people who manage that role.
- Orange Tint, 18px corners, a thin orange line, 14px × 16px padding.
- A 36px avatar, then "ZAINABU MSHAMU asks for access" (Geist 600 14.5px), and "From Applicants · today 09:14" in Slate Soft 12.5px.
- One orange Small **Add “Access primary school data”** for each missing permission the reader can give, then a ghost Small **Decline**. Add selects the box below; nothing changes until Save changes.
- When every permission is selected, a green line with a check says "Selected below. Press Save changes."
- Up to 560px the avatar goes and each button takes the full width.

**Code block** (`CodeBlock`, design site round, 27 Nov 2026)
- A command or a few lines of settings on Lavender Chrome: 16px corners, a thin Indigo Line, monospace 13px/1.6 in Indigo Night, 14px × 52px × 14px × 16px padding.
- The code chip's 30px copy button sits 10px in from the top-right corner, on Paper with a thin line.
- Long lines scroll sideways inside the block.
- An optional 12px Slate Quiet label above it names a file.
- Copying confirms with a toast. When the browser refuses the clipboard, the text is selected so it can be copied by hand.

**Stat card** (`StatCard`, #520)
- A number card, such as Home's two.
- Paper, 22px corners, thin Indigo Line (Line Strong on hover), 14px × 14px × 12px × 18px padding.
- Top row: an 18px icon, then 8px, then the title (Geist 600 14px, Ink). A long title wraps under its own first word, never under the icon.
- Round buttons sit on the right of that row, 36px with the 44px target.
- The number goes under the icon on the left: Exo 800 italic 48.5px, Rahmah Indigo. Its trend is beside it (Geist 700 15px): green arrow up, red arrow down, an indigo line for no change.
- The card's own graph fills the bottom.
- At rest the icon is indigo in one colour, with nothing behind it.
- Hovering the card, or focusing a button in it, makes the icon active: its detail turns Sunrise Orange, and a 32px Lavender Whisper circle grows behind it in 280ms. The circle sits outside the layout, so nothing moves.
- Under reduced motion the circle fades in without growing.
- The owner asked for the change to stay small and quiet (2026-11-25).
- A stat card's button that matters only sometimes (Reset after a past day) shows on hover or focus, and always on a touch screen (`StatCardHoverButton`).
- Stat cards beside a chart go in a `StatColumn` (Home): one under another in the 300px side, 14px apart, sharing the chart's height; side by side under the chart once the page is too narrow for both; one under another on a phone.

**7-day line** (`Spark`, Home's stat cards, #323)
- At the foot of a stat card, 76px tall: a smooth Confetti Violet curve, 2.25px, through a point a day. It never overshoots between two days.
- A soft violet glow under it, a 7px white dot a day with a violet ring, and a 10px Rahmah Indigo last dot.
- Hovering a dot shows the charts' tooltip (Charts): the number in bold over its day, such as "Wed 9 Dec".
- A screen reader hears one picture: "Last 7 days", then each day and its number.

**Charts** (`Chart`, `ColumnChart`, `LineChart`, `BarList`, `RingChart`, Home's chart card, #405)
- One indigo hue: Rahmah Indigo and its lighter steps (`--gf-chart-*`), the glow in Confetti Violet.
- The plot: a Lavender Mist line for each step of the scale (at most five), its number in 11px Slate Quiet on the left; each mark's label under it in 11.5px Slate Soft, a long name on two lines.
- Columns: a thin indigo column a point, at most 28px wide, 4px top corners, 80% opacity on hover or focus.
- The line: 2.5px Rahmah Indigo with a violet glow under it and a 9px dot a point. The point still running is a lighter dot that the line runs into dashed. A hovered or focused point shows a guide line and its dot grows.
- Bars: a 26px bar a row fading in from the left, its number in 600 Ink past its end (no tooltip); a quiet row is lighter. On a card under 520px wide the names take 80px in 12px.
- The ring: 200px, slices with small round corners and a soft indigo shadow, the total in Exo 800 italic 34px Rahmah Indigo over a 12px Slate Soft word. Its list beside it: shade, name, number in 600, share in quiet figures; a row lights Lavender Whisper on hover or focus.
- A column, a point of the line, a seat capsule or a row of the ring's list shows its number in bold over what it is in a light tooltip on hover and keyboard focus: Paper, 10px corners, a thin Indigo Line, 14px 700 Indigo Night over 11.5px Slate Quiet. It stays inside the chart, stays open while the pointer is on it, and Esc hides it.
- On a card under 520px wide (`kit-ch-box`) the labels stand up, hanging from the axis.
- Nothing to count: a plain Slate Soft line in the card (`ChartEmpty`).

**Link tile** (`LinkTile`, Home's Quick actions)
- Paper, 22px corners, a Line Soft outline, 14px × 16px padding.
- The featured icon in a 40px Lavender Whisper disc, the title in 600 14px over a 12px Slate Quiet caption, an indigo chevron at the end.
- Hover: Line Strong, a 2px lift and the Card shadow; no lift under reduced motion.
- Laid out in a Bento.

**Linked number tiles** (`StatTiles`, `StatTile`, the agents' Home)
- Four across, two up to 860px, 12px apart.
- Each: Lavender Chrome, 20px corners, the thin Indigo Line, 14px × 16px padding; a 13px 500 Slate Soft label over an Exo 800 italic 32px number in Rahmah Indigo.
- `tone` turns the number green (good) or red (bad).
- Hover: Lavender Whisper, Line Strong and a 1px lift; no lift under reduced motion.

**Sample tile** (`SampleTile`, the design site's icon and illustration galleries)
- The picture over its words, centred.
- `chrome`: Lavender Chrome, 14px corners, 12px × 4px padding (8px at the foot), 6px apart: a 22px icon over its name.
- `indigo`: Rahmah Indigo, 14px corners, 8px × 12px padding, 4px apart, the words in Paper: an icon on indigo.
- `line`: Paper, the Line Soft outline, 20px corners, 16px × 12px padding (14px at the foot), 10px apart: an illustration over its caption, whose lines stack 4px apart.

**Count cards beside a tall table** (`CountFigure`, `TileGrid`, Reports)
- A count: Geist 600 30px tabular figures in Ink over a 12.5px Slate Quiet line saying how it is counted.
- The grid: one column; two from 640px, a lone last tile spanning both; three from 1024px, the tall table (`side`) in the third column across three tile rows, so it ends level with the last tile. A card across under them (`wide`) takes the width. Each card fills its place.

**Card part and its heading** (`CardPart`, `SubHeading`)
- A later part of a card sits below a Lavender Mist line: 14px from the line to the part, its children 12px apart.
- A lone action at a card's foot, such as Delete under the Family page's student card, sits at the right in a part set to the end (`CardPart end`).
- Where nothing comes above it in the card, the same part has no line (`CardPart bare`): its heading and children 12px apart, as a record's Earlier requests with none waiting and Earlier interviews.
- A public card's closing line under its form is its foot (`CardPart foot`): 16px under the form, its words centred in kit quiet text, as the sign-in card's Sign up foot. The Discount code sign-up's "Already set a password? Sign in".
- A part with a small button at its right, such as the prior sibling's Switch with Edit, puts the button top-aligned, 8px from the part (`Beside`).
- Its heading is Exo 800 italic 15px in Rahmah Indigo, an h3 under the card's h2. The titles of "Before you save" and "If you grant it" use its look too.
- Under a switch or tick at a card's top, the next part takes the line on its top; nothing draws a line under itself.
