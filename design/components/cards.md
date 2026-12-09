### Cards
- **Card:** Paper, 24px corners, thin Indigo Line, the Card shadow, 22px × 24px padding (18px under 860px). Its title in the Card title style, with an optional caption under it.
- **Task card:** Paper, 40px corners, no outline, the Indigo lift, 30px × 28px padding (32px corners and 24px × 18px padding up to 860px). One per page.
- **Inset box:** an outlined box inside a card for one item on its own (the current interview): 20px corners, the 1.5px Indigo Line, 14px × 16px padding. A box that waits on staff takes the wait note's tint, no line (`InsetBox tone="wait"`).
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
