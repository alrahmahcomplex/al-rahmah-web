---
name: Al-Rahmah Complex
description: One design language for parents and staff. An open invitation, from the Admission form to the admissions desk.
colors:
  rahmah-indigo: "#0900bb"
  indigo-deep: "#070099"
  indigo-night: "#03004d"
  lavender-mist: "#e0dcf9"
  lavender-whisper: "#f2f0fc"
  lavender-chrome: "#f8f7fd"
  indigo-line: "rgb(9 0 187 / 0.22)"
  indigo-line-strong: "rgb(9 0 187 / 0.45)"
  indigo-line-soft: "rgb(9 0 187 / 0.12)"
  sunrise-orange: "#ee7300"
  sunrise-ember: "#cc6200"
  sunrise-deep: "#b35500"
  orange-tint: "#fff4e8"
  peach-glow: "#ffcfa6"
  paper: "#ffffff"
  slate-ink: "#1e293b"
  slate-soft: "#475569"
  slate-quiet: "#64748b"
  slate-quiet-on-tint: "#566478"
  placeholder: "#8a94a6"
  go-green: "#0f7a3d"
  green-tint: "#eefbf3"
  alert-red: "#c81e1e"
  red-tint: "#fef2f2"
typography:
  page-title:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    fontStyle: italic
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  question:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    fontStyle: italic
    lineHeight: 1.18
  card-title:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    fontStyle: italic
    lineHeight: 1.3
  section-title:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 800
    fontStyle: italic
    lineHeight: 1.3
  label-band:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 800
    fontStyle: italic
    letterSpacing: "1px"
  action:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    fontStyle: italic
  nav-current:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 700
    fontStyle: italic
  nav-group:
    fontFamily: "Exo, system-ui, sans-serif"
    fontSize: "10.5px"
    fontWeight: 700
    fontStyle: italic
    letterSpacing: "0.06em"
  body:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  body-public:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  field:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
  row-title:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "14.5px"
    fontWeight: 600
  nav:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
  caption:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
  chip:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
  table-head:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
rounded:
  nav-row: "14px"
  note: "16px"
  choice: "20px"
  menu: "22px"
  card: "24px"
  stage: "28px"
  sheet: "28px"
  hero: "40px"
  pill: "9999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-go:
    backgroundColor: "{colors.sunrise-orange}"
    textColor: "{colors.paper}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    height: "44px"
    padding: "0 22px"
  button-go-hover:
    backgroundColor: "{colors.sunrise-ember}"
    textColor: "{colors.paper}"
  button-go-wide:
    backgroundColor: "{colors.sunrise-orange}"
    textColor: "{colors.paper}"
    rounded: "{rounded.pill}"
    height: "52px"
    width: "100%"
  button-ghost:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.rahmah-indigo}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    height: "44px"
    padding: "0 22px"
  button-small:
    rounded: "{rounded.pill}"
    height: "36px"
    padding: "0 16px"
  button-round:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.rahmah-indigo}"
    rounded: "{rounded.pill}"
    size: "44px"
  button-round-bar:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.rahmah-indigo}"
    rounded: "{rounded.pill}"
    size: "40px"
  input-pill:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.slate-ink}"
    typography: "{typography.field}"
    rounded: "{rounded.pill}"
    height: "52px"
    padding: "0 20px"
  input-pill-compact:
    backgroundColor: "{colors.lavender-chrome}"
    textColor: "{colors.slate-ink}"
    rounded: "{rounded.pill}"
    height: "44px"
    padding: "0 20px 0 40px"
  choice-row:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.choice}"
    height: "60px"
    padding: "10px 56px"
  choice-row-selected:
    backgroundColor: "{colors.rahmah-indigo}"
    textColor: "{colors.paper}"
  filter-pill:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.rahmah-indigo}"
    rounded: "{rounded.pill}"
    height: "36px"
    padding: "0 14px"
  filter-pill-pressed:
    backgroundColor: "{colors.rahmah-indigo}"
    textColor: "{colors.paper}"
  chip-status:
    typography: "{typography.chip}"
    rounded: "{rounded.pill}"
    height: "24px"
    padding: "0 10px"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.card}"
    padding: "22px 24px"
  card-task:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.hero}"
    padding: "30px 28px"
  nav-row:
    textColor: "{colors.slate-soft}"
    typography: "{typography.nav}"
    rounded: "{rounded.nav-row}"
    height: "26px"
    padding: "0 10px"
  nav-row-current:
    backgroundColor: "{colors.lavender-whisper}"
    textColor: "{colors.rahmah-indigo}"
    typography: "{typography.nav-current}"
  note-info:
    backgroundColor: "{colors.lavender-whisper}"
    textColor: "{colors.indigo-night}"
    rounded: "{rounded.note}"
    padding: "12px 14px"
  toast:
    backgroundColor: "{colors.indigo-night}"
    textColor: "{colors.paper}"
    rounded: "{rounded.pill}"
    padding: "10px 18px"
  name-band:
    backgroundColor: "{colors.rahmah-indigo}"
    textColor: "{colors.paper}"
    typography: "{typography.label-band}"
    rounded: "{rounded.pill}"
    height: "44px"
---

# Design System: Al-Rahmah Complex

## Overview

**Creative North Star: "The Open Invitation"**

Al-Rahmah's printed flyers show a school that is open and waits for the child: stacked indigo pills, bold italic type that leans forward, one orange call to enrol. The screens give the same feeling, in Al-Rahmah Indigo with a warm orange for each next step.

A parent fills in the Admission form. A member of staff registers a student at the admissions desk. Both see the same family of screens: the same pills, lavender wash, Exo italic and progress bar. The owner wants staff to enjoy registering a student as much as a parent enjoys applying.

- There is **one design language and one volume**.
- The Admission form (`components/guided-form/`) is the reference implementation. The staff app uses all of it.
- The earlier split, a loud public side and a quiet neutral staff side ("The Quiet Staff Rule"), is retired (owner, 2026-11-11).
- The approved staff prototype is the visual reference for each staff screen it shows: <https://claude.ai/artifact/5Hs5yCjHeifmHpvHg2yeYr> (Design A, icon set 1).
- If this file and the prototype give different values, the prototype is correct. Correct this file.
- To read this file: each `##` and `###` section is one page of the design site and of the `kit` tool (`rules/<section>/<sub-section>`). Open only the section you need.

**Key Characteristics:**
- Two brand colours, Rahmah Indigo and Sunrise Orange, on white and a pale lavender wash.
- Exo is always italic: page titles, questions, card titles, buttons, the current sidebar item.
- Geist is upright: all text that people read in quantity or type.
- A pill wherever a person presses or types. Large soft corners on cards.
- White cards with a thin indigo outline and a soft indigo shadow. Only the card that holds the task is lifted.
- A clean desk: whitespace, one idea per block, subtle motion, no count badges (The One Pip Rule).

## Colors

- The tokens are `--gf-*` custom properties in `app/tokens.css`. The root layout loads them on every page.
- `app/globals.css` maps them to Tailwind utilities (`bg-gf-whisper`, `text-gf-indigo`, `shadow-gf-card`, `bg-gf-wash`).
- It also keeps Tailwind's `blue-*` and `orange-*` scales. Rahmah Indigo is `blue-600`. Sunrise Orange is `orange-500`.
- Use a token. Do not write a new hex value.
- `scripts/design-lint.mjs` fails CI on a hex value in `components/kit/`, `components/icons/` or a staff route, and on upright Exo anywhere.

### Primary
- **Rahmah Indigo** (`--gf-indigo`, `#0900bb`): titles, links, the current sidebar item, selected choices, outlines of round buttons, line icons when active.
- **Indigo Deep** (`#070099`): the Visited chip's text, and pressed states on indigo.
- **Indigo Night** (`--gf-indigo-night`, `#03004d`): toasts, the illustration outline, and the backdrop of sheets and the phone drawer at 40%.

### Secondary
- **Sunrise Orange** (`--gf-orange`, `#ee7300`): the one next step on a screen, the bell's unread pip, the text caret in fields. White text on it (The ShuleFasta Button Rule).
- **Sunrise Ember** (`--gf-ember`, `#cc6200`): an orange button on hover and when pressed.
- **Sunrise Deep** (`--gf-orange-deep`, `#b35500`): orange text on white or on the orange tint. Examples: a finished group's number in the progress bar, a waiting chip.
- **Orange Tint** (`--gf-orange-tint`, `#fff4e8`) and **Peach Glow** (`#ffcfa6`): warm fills. Peach Glow is the soft shape inside an active icon.

### Tertiary
- **Lavender Mist** (`--gf-mist`, `#e0dcf9`): dividers between rows and sections, empty progress chips, the lavender wash.
- **Lavender Whisper** (`--gf-whisper`, `#f2f0fc`): the current sidebar item, hover on outlined buttons, icon discs, info notes.
- **Lavender Chrome** (`--gf-chrome`, `#f8f7fd`): hover on rows and choices, the top-bar search field at rest.
- **Indigo Line** (`--gf-line`, indigo at 22%): the thin outline (`--gf-stroke`) of cards, inputs, round buttons and chips.
- **Line Strong** (indigo at 45%): outlines on hover, and ghost buttons.
- **Line Soft** (indigo at 12%): the faintest rings.

### Neutral
- **Paper** (`#ffffff`): cards, inputs, sheets, the sidebar, the frame around the stage.
- **Slate Ink** (`--gf-ink`, `#1e293b`): body text.
- **Slate Soft** (`#475569`): subtitles and resting sidebar items.
- **Slate Quiet** (`#64748b`): captions and table headings, on white only, where it reads 4.76:1. Never icons: icons are indigo.
- **Quiet on tint** (`--gf-quiet-on-tint`, `#566478`): the same text on Lavender Whisper, Chrome or Mist, or on a note's tint. Slate Quiet is under 4.5:1 there. Quiet on tint reads 4.52:1 on Mist.
- **Placeholder** (`#8a94a6`): placeholder text.
- **Go Green** (`#0f7a3d`) on **Green Tint** (`#eefbf3`): success marks and the finished-group tick.
- **Alert Red** (`#c81e1e`) on **Red Tint** (`#fef2f2`): field errors and destructive confirmation.

### The page wash
- Every page body sits on a lavender wash.
- The staff look reads `--gf-wash`: `linear-gradient(135deg, #f6f5fd 0%, rgb(224 220 249 / 0.35) 45%, #fff 100%)`, 30% fainter since prototype v38.
- On staff screens the wash fills the stage (see Layout), not the white frame around it.
- The public pages still draw the old wash (`#f2f0fc` through half Mist) with their own classes, until they move to v38.

### Named Rules
**The One Invitation Rule.** Sunrise Orange marks the one next step on a screen. If two buttons are orange, one of them is wrong. A sheet counts as its own screen while it is open.

**The ShuleFasta Button Rule.** Every orange action looks the same.
- `#ee7300`, white Exo 600 italic text, `#cc6200` on hover, the Sun lift shadow, an indigo focus ring, a full pill.
- Build it with `ContinuePill` (`variant="go"`) or the `orange` variant of `components/ui/button.tsx`.
- White on `#ee7300` measures about 3.0:1. WCAG AA asks 4.5:1 for normal text.
- The owner accepted this on 2026-11-06 and chose `#ee7300` on 2026-11-09. It is a recorded risk, not a defect to fix.
- Do not add dark text or a darker orange to raise the contrast.
- Keep labels short and at least 14px.

**The One Pip Rule.** The only unread marker in the staff app is the orange pip on the notification bell. The sidebar, page titles, rows and tabs never show a count badge. Write a count a person needs in words: "3 interviews today", "4 follow-ups due".

## Typography

- **Display font:** Exo, italic only, self-hosted through `next/font/local` from `@fontsource-variable/exo`.
- **Body font:** Geist, with a system-ui fallback.
- Exo italic is the flyer's voice: geometric, fast, leaning toward the reader.
- Geist carries names, numbers, tables and all typed text.

### Hierarchy
| Role | Font | Size and weight | Used for |
|---|---|---|---|
| Page title | Exo italic | 800, 28px/1.15, −0.01em, Rahmah Indigo, `text-wrap: balance` | The one `<h1>` on a staff page. 34px on a narrow centred page such as Today; 24px under 860px (26px on narrow pages). |
| Question | Exo italic | 800, 26px/1.18 | An open question in a guided form, a lifted task card's title, a sheet's title, a finished screen's title. |
| Card title | Exo italic | 800, 17px/1.3, Rahmah Indigo | A card's heading, the bell popover's heading. |
| Section title | Exo italic | 800, 15px/1.3, Rahmah Indigo | A section inside a card or sheet ("Student", "Custodian"). |
| Action | Exo italic | 600, 16px (14px small, 18px wide) | Button labels (Go, Ghost, Small, Wide). Filter pills rest in Geist 600 and turn Exo italic only when pressed; chip buttons stay Geist 600 when pressed. |
| Current sidebar item | Exo italic | 700, 13.5px | The one current entry in the sidebar, and a pressed filter pill. |
| Sidebar group | Exo italic | 700, 10.5px, uppercase, 0.06em, indigo at 62% | "FRONT DESK", "ADMISSIONS"… |
| Brand title | Exo italic | 800, 11–14px, Rahmah Indigo | "Al-Rahmah Complex" in the sidebar; its size follows the sidebar's width. |
| Label band | Exo italic | 800, 15px, uppercase, 1px | The badge in the brand top bar. |
| Subtitle | Geist | 400, 14.5px, Slate Soft, max 62ch | The line under a page title. |
| Body | Geist | 400, 14px/1.5 staff, 16px public | Reading text. Lines stay under 75ch. |
| Row title | Geist | 600, 14.5px | A name in a list row; 16px in a summary row. |
| Sidebar item | Geist | 500, 13px, Slate Soft | Resting sidebar entries. |
| Table | Geist | 400, 14px; headings 600, 12px, Slate Quiet | Tables. |
| Caption | Geist | 400, 12.5px, Slate Quiet | The second line of a row, a reason under a value. |
| Chip | Geist | 600, 12px | Status and tag chips. |
| Field | Geist | 400, 17px (15px compact) | What people type. |

- Numbers that line up (money, Admission Numbers, times, counts in tables) use `font-variant-numeric: tabular-nums`.
- An Admission Number shown as the result of a finished task is Exo 800 italic 20px, Rahmah Indigo.

### Named Rules
**The Lean Forward Rule.** Exo is always italic. Upright Exo never appears, on any page.
- Check the rendered page: no element whose computed `font-family` starts with Exo has `font-style: normal`.
- Exception: a few small lines on the sign-in, password and Discount code pages still set Exo upright. `scripts/design-lint.mjs` lists them by file and allows no more, until a prototype the owner approves turns them italic.

**The Geist Work Rule.** Typed text, table cells, names, numbers and paragraphs are Geist, upright. Exo never sets a table cell, a field's value or a paragraph.

**The Readable Field Rule.** Text a person types is at least 16px on a phone, so iOS does not zoom.
- The full field is 17px.
- The compact 44px field and the 40px top-bar search are 15px from 861px up and 16px below.

## Layout

### Public pages
- One column, phone first. Content sits in a centred stack.
- Hero cards are narrow (325px, capped at 90vw), on the lavender wash.
- Page padding: 16px on phones, 32px from 640px.
- The Admission form opens with the brand top bar and runs inside one task card.

### The staff shell (desktop, from 861px)
A white frame holds a sidebar on the left and one rounded **stage** on the right. The stage holds the page.

- **Frame:** the body is Paper. 16px side padding (or the safe-area inset if larger), 4px above the shell, 12px below.
- **Top bar:** 54px tall, in the white frame above the stage, not inside it. From the left: the sidebar toggle, the search field (`flex: 0 1 520px`), a spacer, the notification bell, the signed-in person's pill. The toggle is aligned with the stage's left edge, so it moves with the stage when the sidebar folds or resizes.
- **Stage:** fills the rest. 28px corners, the lavender wash, `overflow: hidden`. Its thin outline (`rgb(9 0 187 / 0.18)`, inset) is drawn on a layer above the content, so the border stays visible while content scrolls beneath it.
- **Page:** a scroll area inside the stage: 26px top, 40px side and 56px bottom padding. The page column is capped at 1180px, centred.
- **Narrow pages:** a narrow page such as Today uses a 660px centred column. A guided form uses a 640px centred column.
- **A page that fills the stage:** its last block is marked `data-stage-fill` (Staff and roles). That block takes the stage's height down to 20px from its bottom (12px up to 860px), and its cards scroll inside. Under 480px of height the stage scrolls.
- **Grids:** cards and columns are 24px apart. A two-column page is `minmax(0, 1.25fr) minmax(280px, 0.9fr)`. A list beside a detail is `320px minmax(0, 1fr)`. Both fall to one column at 1000px.

**Outside scrollbar** (`ScrollBar`)
- The stage's native scrollbar is hidden.
- A 4.5px bar is drawn in the white gutter right of the stage: 10px outside its edge, from 72px below the top to 18px above the bottom.
- Thumb: `#cbc5f6`, at least 36px tall, Line Strong on hover and while dragged.
- Pressing the track jumps there. Dragging the thumb scrolls.
- It shows only when the page can scroll.
- It is not drawn on a touch screen (`pointer: coarse`), where the stage scrolls natively.
- A filling card gets the same bar just outside its right edge: 10px out, from 18px below its top to 18px above its bottom (Cards).
- Nothing in the app shows the browser's own scrollbar with arrows (owner, 28 Nov 2026).

**Bento grid** (`Bento`, prototype v40, Design system)
- Cards set side by side as equals use the kit's `Bento`, 14px apart.
- Every card in a row is as tall as the tallest, with its content at the top.
- A short last row fills the width. Three columns: a lone last card spans all three; of two last cards the second spans two. Two columns: a lone last card spans both.
- The columns follow the grid's own width: one, two from 580px, three from 880px.
- The two layouts under Grids keep their columns and their 24px.
- Reports draws the same rule in its own grid, because its table stands beside the count cards. On wide screens the three rows of counts share the table's height, so the table ends level with the last count. From 640px to 1023px the table goes full width under the counts.

### The sidebar
**Head**
- 54px tall.
- The round logo: a 36px circle with a thin Indigo Line outline, 6px from the left.
- Beside it: "Al-Rahmah Complex" (Brand title) over "Admissions Portal" (Geist, 0.8× the title's size, Slate Quiet).
- The pair is centred on the logo's centre line at every title size.

**Groups**
- Order: Front desk, Admissions, Referrals, Money, Admin, each named in the Sidebar group style.
- A group with nothing the person may see is left out (`app/staff/navigation.ts`).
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

### The staff shell on a phone or small tablet (up to 860px)
- One column. The top bar sits above the stage.
- A 40px Menu button replaces the toggle. The person's pill shows only the initials.
- The sidebar becomes a drawer: 272px wide, Paper, 28px corners on its right side, the Indigo lift.
- The drawer slides in from the left in 420ms, over a frosted Indigo Night backdrop (40%, 6px blur).
- Choosing an entry or tapping the backdrop closes it.
- The stage's padding drops to 16px top, 14px sides, 36px bottom. Card padding drops to 18px.

### The design site (design.alrahmahcomplex.or.tz)
The design system has its own site (prototype v6, owner, 27 Nov 2026). The shell is every site's signature, so the site sits in the same frame.

- **Docs:** the site is docs (owner, 29 Nov 2026): small pages, not one long page, written for an AI first and a person second.
- **Sidebar:** three pages under the group Pages: Design system, Rules, Connect an AI. Every part is under the Design system row, in its group, as a link to its own page.
- **Design system page:** the start. The rules for every screen as link rows, then a card per group with its parts as link rows.
- **A part's page:** the part's card alone. Then a card "Use it": the import in a code block, the group, where the code is, the path for an AI in a code chip. Then a card "Rules" with link rows to its rules.
- **Rules:** lists DESIGN.md's sections. Each section and sub-section is a page, with the pages before it as links in its title's line.
- **For an AI:** the same pages go to an AI as text, one at a time, through `llms.txt` and the MCP server's one tool (`lib/design-site/docs.ts`).
- **Top bar:** the toggle, a search that narrows the parts on the start page, and a pill in the person's place. The pill reads "Open · For 30 days": a 30px indigo circle with the lock (white, its detail light orange). It opens a popover to lock the browser. No bell.
- **Before the password:** the bare shell. The brand in the top bar, nothing else. The lock screen's task card is in the middle of the stage: the step icon with the lock, the title, the password field, a wide Go button "Open".
- **Language:** English only.
- **Routing:** every page is static. The routing layer shows the lock screen until the browser gives the password (`lib/site-hosts.ts`).

## Elevation & Depth

- Shadows are tinted indigo or orange, never grey.
- Only the four below exist.

### Shadow Vocabulary
- **Card** (`0 1px 2px rgb(9 0 187 / 0.04), 0 12px 28px -18px rgb(9 0 187 / 0.22)`): every resting white card on the stage.
- **Indigo lift** (`--gf-lift`: `0 30px 80px -15px rgb(9 0 187 / 0.25)`): the one task card, menus, popovers and the phone drawer.
- **Sheet** (`0 -20px 60px -10px rgb(9 0 187 / 0.3)`): a sheet rising from the bottom.
- **Sun lift** (`--gf-sun`: `0 4px 6px -1px rgb(238 115 0 / 0.25), 0 2px 4px -2px rgb(238 115 0 / 0.25)`): orange buttons.

### Named Rules
**The One Lift Rule.** On a page, only the card that holds the task (a guided form, the check-in question, a finished screen) carries the Indigo lift, and it drops its outline. Every other card keeps the outline and the Card shadow. Floating layers (menus, popovers, the drawer) also lift, because they sit above the page.

## Shapes

- The form language is the capsule.
- Full pills: buttons, fields, filter pills, chip buttons, status chips, sidebar rows, the person's pill.
- Circles: round buttons.
- Exception, choice tiles: segmented choices have 16px corners, choice rows 20px, the default tile 24px.
- Corners grow with the surface: 12px sidebar section rows, 16px notes, 18px toasts, 20px choice rows and summary boxes, 22px menus, 24px cards, 28px stage and sheets, 40px task cards.
- Outlines in the staff look are 0.75px Indigo Line (`--gf-stroke`), half the old 1.5px since prototype v38.
- The Admission form's own parts keep 1.5px until it moves to v38.
- Dividers inside a card are 1px Lavender Mist.
- Nothing has a square corner.

## Components

- All of these are built once and shared.
- Parent pages and staff pages import the same components.
- A staff screen never restyles a shadcn default in place.

**The Kit First Rule.** Build every screen, staff and public, only from the design kit: `components/kit`, the guided form's parts (`components/guided-form`), the icons (`components/icons`), the illustrations (`components/illustrations`) and the brand parts (`components/brand`). If the kit does not have a part yet, add it to the kit first. A part is, for example, a field variant, a button, a card, a banner, an empty state, an icon or an illustration. Add it in this order:

1. The prototype draws the part on its Design system page, in every state, and then on the screens that use it. The owner approves both (AGENTS.md, UI and UX changes).
2. The build adds the part to the kit and shows it on the design site (design.alrahmahcomplex.or.tz, `/design` locally; it was `/staff/kit`) in every state, on a page of its own. The part gets its entry in `lib/design-site/catalog.ts`, in this file and in the kit's README. The catalogue feeds the part's page, the sidebar, llms.txt and the MCP server. A test fails when a kit file belongs to no part.
3. Only then does a screen use it.

- A screen never draws its own version of a part.
- A screen never keeps a one-off copy of a part.
- A screen never changes a kit part's look (colour, size, corners, lines, motion) in its own CSS.
- The screen owns only the layout around the parts: grids, gaps and order.
- The owner set this rule on 21 November 2026.
- Parts built before it that sit outside the kit are listed in #508. Each moves into the kit through a prototype the owner approves, not as a side effect of other work.

### Buttons
- **Go:** Sunrise Orange pill, 44px, 22px side padding, white Exo 600 italic 16px, Sun lift. Hover: Sunrise Ember and a 2px rise. Press: scale 0.96. Pending: 70% opacity, no rise, and the label says what is happening ("Saving…"). A Continue button always ends with the `right` chevron.
- **Ghost:** white pill, thin Line Strong outline, indigo label. Hover: Lavender Whisper. The other way forward ("Review", "Yes, add a student").
- **Bad:** white pill, thin Alert Red outline, red label. Hover: Red Tint. A step that removes, declines or clears ("Decline application", "Yes, clear the form").
- **Warn:** white pill, thin Sunrise Deep (`#b35500`) outline and label. Hover: Orange Tint. A step back that can be undone ("Withdraw request").
- **Only Go is filled.** No button is ever filled red. The `destructive` variant of `components/ui/button.tsx` is outlined too.
- **Small:** 36px tall, 16px padding, 14px label. For actions inside a card or a page header.
- **Wide:** full width, at least 52px, 18px label. At the foot of a task card or sheet. A wide ghost that adds something is 64px with 24px corners.
- **Round:** a 44px outlined circle in a guided form (Back, Start over, the brand menu). A 40px outlined circle in the staff top bar (the bell, the Menu button). A 36px borderless circle to close a sheet. Hover: Lavender Whisper. Press: scale 0.92.
- **Text link:** indigo, 600, 14px, underlined 3px below ("Edit", "Add", "Clear").

**Focus**
- Buttons, choices, links and rows show a 3px indigo outline at 47% (`--gf-focus-ring`), 2px out: 3.16:1 on Paper and 3.07:1 on Lavender Whisper, over the 3:1 a focus ring needs.
- The guided form draws the same ring everywhere, the public forms included (#403). Its choices, round buttons and switch draw it in `guided-form.css`. `ContinuePill`, `ChangeLink`, `OfferPill`, `InfoButton`, the sheet's close button and the brand menu draw it through `ring-(color:--gf-focus-ring)` (they were 40%, 2.59:1 on Paper).
- The `orange` button variant of `components/ui/button.tsx` and the Discount code pages' own links and buttons draw the same `--gf-focus-ring` ring (#451).
- Fields are different: their outline turns solid indigo, with a 4px ring at 12% (see Inputs).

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

### Choices
From the Admission form, unchanged:
- **Choice rows** (`ChoiceTiles layout="rows"`): real radios drawn as 60px rows with 20px corners and a 26px tick circle on the right. Selected: indigo with white text and a white tick.
- **Segmented choices** (`layout="two"` and `"four"`): 52px tiles, 16px corners, 8px apart. Selected: indigo.
- **Default tile** (`DefaultTile`): one 76px tile for the common answer, a small tagline over an Exo 800 italic 26px value.
- **Chip buttons:** 40px pills for many short options. Pressed: indigo.

### Guided form
- The Admission form asks one question at a time through `components/guided-form/`. So do the staff flows the prototype shows as guided: registering students and check-in.
- Small edits on a record (a fee, the father's name, the previous school) stay inline editors inside the record's sheet, as the prototype shows.
- The README of `components/guided-form/` documents the props.
- **Continue:** a wide Go button ending in ›.
- **Finished:** see States.

**Progress bar**
- A sticky row on top of the task card.
- Left: Back, or Start over in its place on the first question. Both 44px round.
- Then groups of 6px chips, one chip per step, each group led by its number in Exo italic.
- When a group finishes: its chips close into one bar, a light runs through it, a green tick lands on its end, and the number cheers, throws small bubbles and turns Sunrise Deep (after 820ms in the React `ProgressBar`, which staff pages reuse).
- Right: an outlined section chip names the group. It hides under 380px.

**Questions**
- The open question is centred, its title in the Question style.
- Answering folds the card into a summary row (`SummaryRow`): a 28px Lavender Whisper dot with an indigo tick on the left.
- The stacked look (`stacked`, approved 25 Nov 2026) is used by the Admission form, Register students, Check-in and the kit demo.
- Stacked, top line: the question's label (13px, Slate Quiet), with `ChangeLink small` (13px regular, underlined, indigo) aligned right.
- Stacked, underneath: the answer across the full width (16px, 600, Slate Ink, or regular Slate Soft for `none` answers), with an optional `sub` line (13.5px, Slate Soft) below it.
- Forms not yet moved to `stacked` keep the two-column layout (#503): label on the left, right-aligned answer and link on the right, stacking where narrow.
- The folded rows are the review. There is no separate check page.
- Group titles sit between groups (`GuidedHead`, with an optional right-aligned `aside` link such as `+ Add Student`).

### Cards
- **Card:** Paper, 24px corners, thin Indigo Line, the Card shadow, 22px × 24px padding (18px under 860px). Its title in the Card title style, with an optional caption under it.
- **Task card:** Paper, 40px corners, no outline, the Indigo lift, 30px × 28px padding (32px corners and 24px × 18px padding up to 860px). One per page.

**Filling card and save bar** (`Card fill`, `SaveBar`, Roles save once, 28 Nov 2026)
- For a screen where people change many things and then save once.
- A filling card takes the height it is given and scrolls its content inside, 22px × 24px padding (18px up to 860px).
- The app's 4.5px scrollbar sits just outside its right edge, in place of the browser's (The staff shell, Outside scrollbar).
- While something differs from what's saved, the save bar is the card's `foot`.
- The save bar: the card's bottom edge on Paper, a Mist line above it and a soft upward Indigo shadow, 12px × 24px padding (12px × 18px up to 860px).
- It holds the alert icon in Dark Orange and "3 changes not saved" (Geist 600 14px, Ink), then a Small ghost Undo changes and a Small orange Save changes ("Saving…" while it runs).
- Up to 520px the two buttons share the full width.
- It rises 14px and fades in over 420ms.
- The card's content scrolls above it, so it never covers a field and nothing scrolls behind it.
- A changed box gets an Added (green) or Removed (red) Tag.
- The page asks before it is left with changes.
- A page puts such a card in a block marked `data-stage-fill`, which takes the stage's height (The staff shell).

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

### Lists
- **List row:** 12px gap, 11px vertical padding, a 1px Lavender Mist line between rows (none above the first). An optional 36px Lavender Whisper disc with an 18px icon. The title in Row title style over a Caption. At the end: a chip, a small button or a 16px indigo chevron. A row that opens something is a link or button with Lavender Chrome on hover.
- **Table:** 14px Geist. Headings: 12px 600 Slate Quiet, padded 6px × 12px × 10px. Cells: padded 12px, with a 1px Lavender Mist top line. A row that opens a sheet is focusable, opens with Enter, and gets Lavender Chrome on hover. Money is right-aligned and never wraps. A total row is bold over a thin Indigo Line. Wide tables scroll sideways inside their card.
- **Key-value list:** a grid of `minmax(110px, 0.8fr) minmax(0, 1.4fr)`, 8px × 14px gaps, 14px. The key in Slate Quiet, the value 600. A reason line under a value is 12.5px Slate Quiet.
- **Section:** inside a card or sheet. 14px padding, a 1px Lavender Mist line between sections, a Section title on top.
- **Filter pills:** 36px outlined pills with a 13px indigo label, in a row above a list, `aria-pressed`. Pressed: indigo with white Exo 700 italic.
- **Search match:** the letters a search matched, in Orange Tint with Sunrise Deep text, 4px corners. Only what matched, never the whole name.
- **Date choice:** the Select's 44px pill with the calendar icon. It opens the month calendar, with Any date (text link) and Today (small ghost) at its foot. A picked day turns the pill Lavender Whisper with the indigo line. One day at a time.
- **List foot:** under a long list. On the left: "Showing 1–50 of 142 interviews" in Slate Soft with the numbers in Ink. On the right: the page numbers (under the words on a phone, still on the right). With a search or filter on, it counts the matches. The rows on show ("1–50") sit in the Rows chip.
- **Page title count and trail:** a total may follow the page title in a pill of the title's height (32px, Paper, the strong Indigo Line, Exo 800 italic 17px). A record opened from a list may lead its title with that list's name as a link in the title's size, then a chevron: "Interviews › Amina Juma Mrisho".

**List toolbar**
- One row above a long list, edge to edge with the table.
- Order: the search field, then any Select, the date choice and the 40px Filter button.
- The search field is the compact field with the search icon. It takes the room the others leave.
- A round 32px Clear shows once something is typed. Escape clears too.
- A Select may name itself inside its pill (`prefix`, Slate Quiet 13px, hidden on a phone) and add a quiet note to each choice in its open list (`hint`).
- The list changes on every letter typed. There is no Search button.
- On a phone the search takes the first line.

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
- A column staff find by searching (a name, a number) neither sorts nor filters.

**Filter button with groups**
- The 40px round Filter button, with the orange dot while any filter is on.
- It opens a popover with each group under a 12.5px Slate Quiet name.
- One choice: rows with counts. The chosen row is Lavender Whisper with a check.
- Several choices: wrapping 32px chips, or tick-box rows.
- Foot: Clear filters and Done.
- A choice applies at once.
- A line under the toolbar says what is on ("Filtered by …"), with Clear filters.

### Chips
- One component shows a lead's status wherever staff see it.
- A chip is a 24px pill, 10px side padding, Geist 600 12px.
- Each status has one tint with dark text, all at least 4.5:1.

| Chip | Background | Text |
|---|---|---|
| Applied | `#f1f5f9` | `#314158` |
| Visited | Lavender Whisper | Indigo Deep |
| Interviewed | `#fff4ec` | `#9f2d00` |
| Enrolled, and "ok" tags | `#f0fdf4` | `#016630` |
| Declined, and "bad" tags | `#fef2f2` | `#c10007` |
| Waiting, Not known yet | Orange Tint | Sunrise Deep |
| Inactive (closure) | Paper, thin Indigo Line | `#45556c` |
| Archived (closure) | `#e2e8f0` | `#314158` |
| Line (a time, a search term) | Paper, thin Indigo Line | Rahmah Indigo |
| Boys, who a stream takes | `#e3f0ff` | `#0b4c8c` |
| Girls, who a stream takes | `#fde8f1` | `#9c1c5a` |

- The lifecycle colours mean only lifecycle.
- Other tags on a lead (Returning family, Initially declined, Seat priority) use the Line chip, and so does a Mixed stream.

### Notes
- A note is a 16px-cornered box, 12px × 14px padding, 14px/1.45 text, with a 16px icon at the start.
- Component: `NoticeBox`. Tones: `info` (Lavender Whisper, indigo text), `good` (Green Tint, dark green), `wait` (warm orange tint, dark orange), `bad` (Red Tint, dark red).
- In the staff look (the kit's `Note`) it also has a thin line in its own colour: indigo at 28%, green at 38%, orange at 42%, red at 38% (v38).
- Never filled.
- A note says one thing and what to do about it.

### Sheets and dialogs
- A sheet opens a row's record, a review or a confirmation, over a frosted Indigo Night backdrop (40%, 6px blur).
- Small edits inside an open sheet (a fee, a name, a previous school) open inline in that sheet's body, not as a second sheet.
- Escape and the backdrop close it.
- Focus moves to the title on open and returns to the opener on close. Tab stays inside.
- Opening takes 320ms.

**Placements** (one component, three placements)
- **Bottom** (always on a phone): rises from the bottom, up to 520px wide and 92% of the screen tall, 28px top corners, the Sheet shadow.
- **Centre** (from 720px): a 28px-cornered card in the middle. It settles from 96% scale.
- **Side** (from 720px): 440px wide, 12px from the right, top and bottom of the window, 28px corners. It slides in from the right.

**Parts** (every sheet has three)
- **Head:** stays at the top, over a 1px Lavender Mist line: the title in the Question style (left-aligned), an optional hint and chips, and a 36px round Close button in the top-right corner.
- **Body:** the only part that scrolls, with a thin Lavender Mist scrollbar and `overscroll-behavior: contain`.
- **Foot:** stays at the bottom, over a 1px Lavender Mist line: the Go button, then the Ghost button, both wide.

### Menus and popovers
- Paper, a thin Indigo Line, 22px corners, the Indigo lift.
- They open from their button's corner in 180ms (scale 0.96 and 6px drop).
- The bell's popover is 340px wide (at most the screen less 32px). It lists new requests as list rows with highlighted icons under a Card title.

### Top bar parts
- **Bell:** a 40px round button with the `bell` icon. Unread requests show the orange pip on its top-right corner: a 17px pill, white Geist 700 10.5px number, a 2px white ring. Opening the popover clears the pip.
- **The person:** a 40px outlined pill: a 30px indigo circle with the initials in Exo 800 italic 12px white, then the name (Geist 600 12.5px) over the role (11px Slate Quiet).

**Search** (prototype KiK2z8WYtqW3ujuhKijF5u v5)
- The 40px top-bar search, 520px wide, "Search a student, an agent code, or something else", with 112px of right padding so the words clear the key hint.
- At rest the key hint sits 12px inside its right end. Focus hides it. Leaving an empty box brings it back.
- While there are words, the round Clear × (32px, centred in its Lavender Whisper hover circle) takes that place.
- Clicking the box opens nothing. The first letter typed opens the results.
- Leaving the box keeps the words and closes the results. Coming back opens them again. Another page or a reload empties it.
- Shift+S comes to the box (`aria-keyshortcuts="Shift+S"`) whenever focus is not in a text field, a text area, a choice list or editable text, with no Ctrl, Meta or Alt held.
- It is a combobox. The arrows move through the rows (`aria-activedescendant`). Enter opens the active row or the first. Esc clears, then leaves the box.
- On a phone there is no key hint.

**Key hint** (`KeyHint`, `KeyCap`)
- Each key is a small keycap: 22px tall, 6px corners, Paper, the Line Strong edge with a 2px bottom so it reads as a key, Geist 600 11px Ink Soft.
- A key may start with a 12px icon (`shift`).
- Keys are joined by a quiet "+": [⇧ Shift] + [S].
- Decorative. The control names its shortcut.

**Search results** (`SearchResults`)
- A popover under the box (Menus and popovers), as wide as the box and at least 560px, inside the window (the window less 24px on a phone), scrolling inside.
- One group per page, in the sidebar's order with the page you are on first.
- A group's quiet head: "Applicants · 12" (Geist 600 12.5px), with an "Open in …" link where that page has its own search.
- A group shows 3 rows, then "Show N more" (indigo Geist 600 13px with the `down` icon) for the rest of what came back.
- A row is 52px: the page's icon in a 36px Lavender Whisper disc, the name in Geist 600 14.5px with the matched letters marked (Search match), one quiet 12.5px line, and the page's own tags at its end.
- The row pointed at or moved to takes the Whisper fill. Its disc turns Paper with a thin line, and its icon's detail turns orange.
- A Lavender Chrome foot names the keys in 20px keycaps: ↑ ↓ move, Enter open, Esc close (not on a phone).
- While the first search runs: a 14px spinner and "Searching…".
- When nothing matches: the kit EmptyState with its `search` picture, "Nothing matches “…”." and "Check the spelling, or try part of a name or a code."
- Choosing a row opens it where it lives and empties the box.

### Toasts
- A save that closes its sheet confirms with a toast. A failure can tell of itself with one.
- A toast is a note at the bottom centre: 18px corners, its tone's tint and thin line (as Notes), its tone's 16px icon, Geist 600 13.5px, 10px × 18px padding, a soft indigo shadow.
- Tones: news (`info`), saved (`good`), warning (`wait`) and failure (`bad`, `role="alert"`; the others are `role="status"`).
- It rises 20px in 280ms and leaves after 2.6s.
- It says what happened and anything the person must do next, in one sentence.

### Confetti
- Two confetti moments. Both are skipped under reduced motion.
- A sent Admission form keeps its existing burst (`components/guided-form/confetti.tsx`: 70 pieces from the success mark over 2.6s, after 820ms) until it moves to v38.
- A finished staff task bursts from the finish mark once its tick has drawn (`rainConfetti`). A green ring pulses out of the mark. Then mixed shapes (strips, squares, dots, triangles, waves and curls) fly out of its centre and flutter down: 60 on a screen under 600px, 85 wider.
- Colours: orange `#ee7300` and `#ffb066`, indigo `#0900bb` and `#7b73ff`, green `#0f7a3d` and `#4cc38a`, nothing else.

### Brand top bar
- Public form pages (the Admission form and the Discount code pages) open with `BrandTopBar` (`components/brand/`) in a 44px | 1fr | 44px grid.
- Left: the round logo in a 44px circle, linking to alrahmahcomplex.or.tz.
- Middle: the badge, a 44px Rahmah Indigo pill in the Label band style. It reads "AL-RAHMAH SCHOOLS" for parents and "AL-RAHMAH COMPLEX" for code holders. Its text steps down at 380, 330 and 300px.
- Right: the 44px outlined Menu button. Its panel holds the Kiswahili | English control and, where the page has a form, a red "Futa fomu yote" that asks once.
- The page title is an `sr-only` `<h1>`.
- On a first visit (no `lang` cookie) a language card grows out of the Menu button over a frosted indigo backdrop. It waits until the visitor picks a language (a tap outside or Escape leaves it open). Then it shrinks straight back into the button, which pops with an orange ring.
- Sign-in (`/auth`) keeps its own card with the indigo name band.

### Offer and price (Admission form)
- The price box sets the full fee on an orange-tint half against the saving on a green-tint half.
- The limited-time note has a clock icon on the orange tint.
- An outlined Sunrise Deep pill and ⓘ buttons open a bottom sheet.
- Every urgency line must be true. No countdowns.

### Icons
- One library, set 1 ("Two lines", since prototype v38), drawn for this app.
- Every staff screen uses it. lucide is left only on the public pages.
- **Grid:** 24 × 24 viewBox, 2px stroke, round caps and joins, no fill on lines.
- **Sizes:** 20px (16px small; 16px in the sidebar; 18px in a row disc; 19px in the sidebar toggle; 24px on its own).
- **Two lines:** each icon is a main outline and a second detail (for example the calendar and its days, the upload's tray and its arrow). Utility glyphs (back, right, check, plus, x, up) and phone and down are a single line.
- **At rest:** Rahmah Indigo, both lines, never grey, whatever the text colour around it (owner, design site round, 27 Nov 2026).
- **Own colour:** a part that gives its icon its own colour keeps it: a button (white on orange, red, dark orange), a tick, a step dot, a note's or a toast's tone, and anything marked `data-icon-tone="inherit"`. On indigo the icon is white.
- **Active:** only the detail turns Sunrise Orange, in 280ms. The main line keeps its colour. On indigo the detail turns light orange (`#ffa24d`). An icon is active when it is hovered, current, inside a pressed button, an open popup or a button that is on, or featured in a row disc.
- **Names:** today, checkin, register, applicants, interviews, followups, reapps, agents, promo, groups, fees, seats, discounts, reopen, reports, roles, audit, search, bell, panel, menu, back, right, check, plus, x, reset, alert, info, phone, user, school, house (the Home entry), link, filter, the form parts' down, calendar and upload, the password field's eye and eye-off, Seats' up (Bring up) and pen (the pencil on a stream), pin (the previous school's region field), tag (a stream's label in a named field), and shift (the Shift key in the search's key hint).
- The prototype holds each path.
- A new icon follows the same grid and splits into a main line and a detail. Add it to the library. Never draw it inline in a page.
- Icons are `aria-hidden`. The button or link around them carries the name.

### Illustrations
- Line drawings in style C, "Soft circle" (prototype v38).
- Only for the moments between work: nothing to show, waiting, longer work and failure.
- Never isometric.
- Working screens (lists, tables, forms, sheets with fields) use line icons, never illustrations.
- **Drawing:** a `0 0 120 100` viewBox. Each picture sits on a Lavender Whisper circle (r 44), with white fills, a 2px Rahmah Indigo line with round caps and joins, one Peach Glow highlight, and Sunrise Orange sparkles.
- **The set** (`components/illustrations`): `search` (a lens with a question mark: nothing matches), `done` (a cup with steam: nothing is due), `inbox` (an empty tray: no requests), `finding` (a lens sweeping a list: loading), `sending` (a paper plane with its trail: longer work) and `oops` (a sad cloud: something went wrong, shown with Try again).
- **Motion:** the lens, cloud and plane bob, the steam rises, the sparkles twinkle and the trail runs, until the picture is removed. Still under reduced motion.
- **Size:** 120–170px wide, centred, `aria-hidden`. The words next to them carry the meaning.

## States

### Loading
- **Opening a staff page:** the page's `loading.tsx` draws its own outline in still Lavender Whisper blocks at the real sizes and corners (`SkeletonBlock` from `components/kit`). `LogoLoader` (`components/brand/logo-loader.tsx`) shows after 300ms where the page title starts. Blocks do not pulse or shimmer.
- **Waiting inside a task** (such as finding a family by Admission Number): the `finding` illustration at 170px (`sending` for longer work) over one Slate Soft 600 line ("Finding the family…"), centred with 90px above and below, `role="status"`.
- **A pressed button:** it changes its label in the same frame and is disabled until the action answers. A button never turns into a spinner alone.

### Empty
- A line illustration at 150px: `search` when nothing matches, `done` when nothing is due, `inbox` when no request waits.
- A 15px Slate Ink title that says why it is empty.
- A Slate Quiet line that says how to get something back.
- At most one action.
- It stands where the list would be, inside the same card.
- Plain, specific words: "No applicant matches. Clear the filter to see everyone."

### Finished
- A finished task replaces its form with a task card.
- In this order: the finish mark, a Question-style title that says what happened ("2 students registered"), a hint that says what to do next, the results (each Admission Number on a Lavender Whisper row with 20px corners), any notes, the next actions.
- The finish mark is the live Admission form's: an 84px Green Tint circle whose 3px green line draws itself in 700ms, then a 5px tick drawn left to right in 420ms.
- The confetti bursts from it once the tick ends (see Confetti).
- Under reduced motion the mark is drawn at once.
- Inside a sheet, a save that keeps the sheet open shows `SuccessMark`: a check drawing itself in 420ms in a 64px Green Tint disc.

### Error
- A failed read inside a page is a `bad` note in plain words that say what to do: "Leads could not be loaded. Try again in a moment."
- A staff page that fails to render shows `app/staff/error.tsx` in the stage: "This page could not be shown", Try again, Back to the staff area, and "Reference: …" (the error digest). Never show the error's own message.
- A missing record shows `app/staff/not-found.tsx`.
- Public `app/not-found.tsx` and `app/error.tsx` say it in Swahili and English at once, with one orange way home.

### Motion
- The table gives the timing of each motion.
- The illustration bob, confetti, the sidebar label roll and the progress bubbles are described with their components.
- Durations come from the `--gf-*` tokens.

| Moment | Motion |
|---|---|
| Page change | Each block of the page rises 10px and fades in over 460ms. Top-level blocks start 0, 50, 100 and 140ms in. Blocks inside a narrow column or a grid start 0, 70, 130 and 180ms in. |
| Hover and colour | 280ms on `cubic-bezier(0.16, 1, 0.3, 1)` (`--gf-ease-out`). |
| Press | Scale 0.92 (round), 0.96 (pill), 0.98 (row) in 140ms. |
| Question folds | 300ms (`--gf-fold`) on the ease-out curve. |
| Sidebar fold and drawer | 460ms; the drawer 420ms. |
| Sheet | 320ms. Popover 180ms. Toast 280ms. |
| Progress group finishes | The bar closes in 420ms. The light runs for 1.1s after 120ms. The mark waits 380ms, then its outline circle (faint Green Tint body) draws in 420ms and its tick in 260ms from the left end, with no filled disc (decision 88). Under reduced motion the finished mark shows at once. The number cheers for 720ms. |

**The Reduced Motion Rule.** Under `prefers-reduced-motion: reduce` the tokens collapse (fast 1ms, medium 120ms, slow 160ms, fold 0ms, fade 120ms, sidebar 1ms). The page rise, label roll, illustration bob, number cheer, bubbles and confetti are off. Sheets fade in place and do not slide. Every new animation adds its reduced-motion rule in the same change.

- The `motion` library (pinned at 14.6.0) loads only through `MotionProvider` (`components/motion-provider.tsx`) in the staff layout, with `MotionConfig reducedMotion="user"`.
- CSS transitions do the rest.
- No parallax, no page-load choreography beyond the rise, no 3D.

### App icon
- Only the Admissions Portal's pages carry the web app manifest and the Apple web-app tags.
- The landing page and the Admission form carry none, so browsers don't suggest installing them (#497).
- A browser's own "Add to Home Screen" still works on any page.
- The manifest is in `lib/portal-app.ts`.
- Every icon is the full Al-Rahmah logo, never the globe-and-book emblem alone.
- The theme colour is Rahmah Indigo.

## Do's and Don'ts

### Do:
- **Do** put every page on the lavender wash, and every staff page inside the stage with its border on top.
- **Do** use Exo italic for titles, questions, buttons and the current sidebar item. Use Geist for all text that people read in quantity or type.
- **Do** keep press targets at the sizes in Components: 44px for Go, Ghost and round buttons in a guided form; 40px for top-bar circles and chip buttons; 36px for small buttons and filter pills; sidebar rows never under 24px. The Admission form's 22px `InfoButton` keeps its size, with an invisible hit area 11px wider on every side.
- **Do** make the next step the one Go button: white Exo 600 italic on `#ee7300` (The ShuleFasta Button Rule).
- **Do** ask a task's questions one at a time through the guided form. Let the folded answers be the review.
- **Do** open edits and confirmations in a sheet. Its title and buttons stay in place while its middle scrolls.
- **Do** build every screen from the kit: icon set 1, the line illustrations and the kit's parts. Add a missing part to the kit and the Design system page first (The Kit First Rule).
- **Do** write counts as words in a sentence.
- **Do** add a reduced-motion rule with every animation.

### Don't:
- **Don't** use upright Exo, anywhere.
- **Don't** put two orange buttons on one screen, or dark text on an orange button.
- **Don't** fill a button red, or fill any button but the orange one.
- **Don't** show a count badge in the sidebar, a tab or a page title. The bell's pip is the only unread marker.
- **Don't** show a scrollbar in the sidebar, or cut off one of its entries.
- **Don't** lift more than one card on a page, or use grey shadows.
- **Don't** use lucide or any other icon set on a staff screen, or draw an icon inline in a page.
- **Don't** put an illustration on a working screen, beside a field, or in a card header.
- **Don't** use old shadcn-neutral parts on a staff screen.
- **Don't** draw a part on a screen that the kit lacks, or change a kit part's look in a screen's own CSS.
- **Don't** set typed text below 16px on a phone.
- **Don't** add a colour outside the palette, or style a lead's status outside the status chip.
- **Don't** invent a screen, a layout or a line of copy that the approved prototype does not show. Ask for a prototype first (AGENTS.md).
