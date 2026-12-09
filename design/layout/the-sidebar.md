### The sidebar
**Head**
- 54px tall.
- The round logo: a 36px circle with a thin Indigo Line outline, 6px from the left.
- Beside it: "Al-Rahmah Complex" (Brand title) over "Admissions Portal" (Geist, 0.8× the title's size, Slate Quiet).
- The pair is centred on the logo's centre line at every title size.
- The logo and name are the kit's `BrandLockup`, which the bare shell uses too.

**Groups**
- Order: Front desk, Admissions, Referrals, Money, Admin, each named in the Sidebar group style.
- A group with nothing the person may see is left out (`groupNav` in `components/kit/shell/sidebar.tsx`).
- Each group name sits in a 38px block, about 20px above the name and 8px under it, so the groups read apart (owner, 28 Nov 2026).

**Rows**
- 34px full pills, 2px apart inside a group, 12px side padding, 12px gap, a 16px icon.
- Hover: Lavender Chrome, indigo text, the icon's detail turns orange, and the label rolls up to a second copy of itself (340ms).
- Current: Lavender Whisper, indigo, Exo 700 italic 13.5px, the icon's detail orange, `aria-current="page"`.

**Always fits**
- The sidebar never shows a scrollbar.
- On a short screen rows shrink from 34px, and group gaps from 38px toward 15px.
- Rows stop shrinking at 24px (WCAG 2.2's minimum target). If the entries still do not fit, the list scrolls with its bar hidden, so no entry is cut off.
- A sidebar that holds a page's sections keeps its rows full height and scrolls.
- On a touch screen (`pointer: coarse`) every row is 44px tall.

**A page's sections** (`SidebarSections`, design site round)
- A page with many sections lists them under its row while the sidebar is open, inside a 1px Lavender Mist line 20px in.
- A 30px chevron at the row's right end folds the list.
- The sections sit in groups. A group name is a button in the Sidebar group style. One group is open at a time.
- A section row: 32px, 12.5px Geist 500, 12px corners, Lavender Chrome on hover.
- Pressing a section row scrolls the stage to the block with that id.
- As the stage scrolls, the section on screen is current (Lavender Whisper, indigo, 600, `aria-current="location"`) and its group opens.
- A section new to the kit carries a small "New" tag in Orange Tint and Sunrise Deep.
- Folded, the list hides. In the phone drawer the rows are 40px.

**Folded**
- 60px wide. Labels and the title fade out. The logo stays.
- Group names become 1px Lavender Mist lines with 14px above and below.
- Each row becomes a circle up to 34px (at least 24px) around its icon, 2px apart. The current one is a 34px Lavender Whisper circle.
- Each folded icon has a tooltip with its label.
- Folding takes 460ms on the ease-out curve.

**Toggle**
- A 40px round button in the top bar, no outline at rest, its icon indigo.
- While the sidebar is open it is pressed: a Lavender Whisper circle, its icon's detail orange (`aria-pressed="true"`).

**Resize**
- A 14px handle straddles the stage's left edge, from 62px below the top to 8px above the bottom.
- It shows a 2px indigo line: at 45% on hover and drag, at 47% (the colour of `--gf-focus-ring`) on keyboard focus. That is 3.16:1 on the Paper frame and at least 3.08:1 on the stage's wash, over the 3:1 a focus indicator needs.
- Dragging sets the open width between two limits.
- Narrowest: the largest of three widths: 212px; the width that leaves the same gap after the longest label as before the icons (page padding plus row padding); the width that fits the brand title at its smallest size (11px) plus an 8px gap.
- Widest: 252px plus half the distance from the stage's edge to the page column, measured with the sidebar at 252px.
- Between the two, the brand title scales from 11px to 14px with the width.
- Double-click returns to the narrowest. Arrow keys move it 8px.
- It is a `role="separator"` with its value and limits.
- The handle is gone while the sidebar is folded, and under 861px.

**Remembered**
- Cookies keep the folded state and the open width, so a reload paints the sidebar as it was, with no jump.
