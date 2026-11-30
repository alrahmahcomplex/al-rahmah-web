# Axe nightly findings on the kit part pages: root causes and fixes

Read-only research against `main` at `c775e152`. axe-core 4.14.0, @base-ui/react 1.8.0. Contrast ratios computed with the WCAG 2 relative-luminance formula.

Two corrections to the brief, both checked in the code:

- **`label-content-name-mismatch` is not on a base-ui Select.** base-ui's `Select.Trigger` has `role="combobox"` (`node_modules/@base-ui/react/select/trigger/SelectTrigger.js:125,193`). axe runs this rule only on widget roles that take their name from their content (button, link, option, tab and similar). Combobox is not one of them, so axe never checks the Enrollment year `Select`. The failing elements are **ChipPicker** triggers: buttons from base-ui's `Popover.Trigger` (`aria-haspopup="dialog"`), and their `#base-ui-…` ids make them look like Select triggers. The chip-picker page has two ChipPickers. The list-toolbar page has one.
- **The `.kit-sel-pre` contrast finding is on the ChipPicker too**: the second demo ChipPicker, which has picks and so the Lavender Whisper fill.

---

## answers-change

### 1. Where
`components/kit/details.tsx:23-34`, the ruled variant of `KeyValueList`:
```tsx
<dl className={cn("kit-kv-ruled", className)}>
  {items.map((item, i) => (
    <div key={i} className="kit-kv-row">
      <dt>{item.key}</dt>
      <dd className={item.numeric ? "kit-num" : undefined}>
        {item.value}
        {item.reason && <small>{item.reason}</small>}
      </dd>
      <span className="kit-kv-act">{item.action}</span>   // line 31: the culprit
    </div>
  ))}
</dl>
```
CSS: `components/kit/kit.css:410-422`
```css
.kit-kv-ruled { margin: 0; display: grid; grid-template-columns: minmax(110px, 0.8fr) minmax(0, 1.6fr) auto; column-gap: 14px; font-size: 14px; }
.kit-kv-row { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; ... }
.kit-kv-row dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.kit-kv-act { display: flex; justify-content: flex-end; }                    /* 417 */
.kit-kv-act .kit-link { font-size: 13px; }                                  /* 418 */
@media (max-width: 520px) {
  .kit-kv-ruled { grid-template-columns: minmax(0, 1fr) auto; }
  .kit-kv-row dd { grid-column: 1; grid-row: 2; }                           /* 421 */
  .kit-kv-act { grid-column: 2; grid-row: 1 / span 2; align-self: center; } /* 422 */
}
```

### 2. Why axe flags it
A `<dl>` may hold only `<dt>`/`<dd>` groups (and `<script>`/`<template>`), or `<div>`s that wrap such groups. A `<div>` inside a `<dl>` may itself hold only `<dt>` and `<dd>`. The `<span class="kit-kv-act">` is a third kind of child in each row's `<div>`, so the list's structure is invalid and screen readers may announce it wrongly.

### 3. Real screens
- Family page, student card: `app/staff/family/student-card.tsx:100-119` (`action: change(...)`, the `GenderSheet` trigger). For staff who can only read, line 121 sets `action = null`, which renders an empty `<span>` in every row. That list is still ruled, and still invalid.

No other live `KeyValueList` passes `action`. `find-family.tsx:200` is an EmptyState action, not a KeyValueList.

### 4. Fix (recommended): make the action a second `<dd>`, rendered only when there is one
A `dt` followed by two `dd`s is valid. A screen reader reads it as "Full name: NEEMA JUMA MRISHO; Change the name, button". Putting the action inside the value's `<dd>` would break the subgrid columns, so use a second `<dd>`.

`components/kit/details.tsx:31`
```tsx
// before
            <span className="kit-kv-act">{item.action}</span>
// after
            {item.action ? <dd className="kit-kv-act">{item.action}</dd> : null}
```
Leaving the cell out when `action` is `null`/`undefined` avoids an empty `<dd>`, which would be read as an empty definition. The grid looks the same: the empty span had zero width, and the `auto` third column and the 14px gap come from `grid-template-columns`. The list stays ruled, because `items.some(item => item.action !== undefined)` still decides that.

The CSS must change with it. Otherwise `.kit-kv-row dd` (specificity 0,1,1) beats `.kit-kv-act` (0,1,0), and under 521px line 421 would put Change in column 1, row 2, on top of the value. Raise the action's rules to `.kit-kv-row > .kit-kv-act` (0,2,0):

`components/kit/kit.css:417-418, 422`
```css
/* before */
.kit-kv-act { display: flex; justify-content: flex-end; }
.kit-kv-act .kit-link { font-size: 13px; }
  .kit-kv-act { grid-column: 2; grid-row: 1 / span 2; align-self: center; }
/* after */
.kit-kv-row > .kit-kv-act { display: flex; justify-content: flex-end; }
.kit-kv-act .kit-link { font-size: 13px; }
  .kit-kv-row > .kit-kv-act { grid-column: 2; grid-row: 1 / span 2; align-self: center; }
```
The action `<dd>` also picks up `margin: 0; font-weight: 600; overflow-wrap: anywhere` from `.kit-kv-row dd`. `margin: 0` is wanted. `.kit-link` sets its own `font: 600 …`, so the weight does not change. "Change" sits in a flex box and does not wrap.

### 5. Visible change
No.

### 6. Tests
- `tests/unit/kit.test.tsx:391-394` renders a KeyValueList with no `action` and checks `getByRole("term")`/`getByRole("definition")`. Not affected.
- `e2e/agent-create.spec.ts:82` uses `getByRole("definition")` on a list with no action. Not affected.
- No test selects `.kit-kv-act`, `.kit-kv-row` or `.kit-kv-ruled`. No Family-page test counts `definition`s. Nothing needs to change. A useful new unit test: a ruled list has only `dt`/`dd` children in each row, and a row with `action: null` has no third cell.

---

## chip-picker

Two findings: `color-contrast` on the prefix of the picked ChipPicker, and `label-content-name-mismatch` on both ChipPickers.

### A. color-contrast: `.kit-sel-pre` on the picked ChipPicker

#### 1. Where
`components/kit/list-tools.tsx:509-516`
```tsx
<button type="button" className={cn("kit-field kit-sel kit-chippick", className)}
  data-on={panel.value.length ? "" : undefined} ...>
  <span className="kit-sel-pre">{panel.label}</span>
```
`components/kit/kit.css:664`
```css
.kit-sel-pre { flex: none; font-size: 13px; color: var(--kit-quiet, var(--gf-quiet)); }
```
`components/kit/list-tools.css:103`
```css
.kit-chippick[data-on] { border-color: var(--gf-indigo); background: var(--gf-whisper); }
```
Demo: `app/design/_kit/list-tools-parts.tsx:233`, the second ChipPicker, with `["KG 1", "STD 3", "FORM 4"]` picked.

#### 2. Why axe flags it
Normal text (13px, weight 400) needs 4.5:1. With picks, the pill is Lavender Whisper `#f2f0fc` (`app/tokens.css:16`). Nothing sets `--kit-quiet` on it, so the prefix stays Slate Quiet `#64748b` (`tokens.css:27`). **#64748b on #f2f0fc = 4.23:1**, which fails. DESIGN.md says Slate Quiet is for white only. `kit.css:20-26` makes every kit part with a tint set `--kit-quiet: var(--gf-quiet-on-tint)`, but this rule was left out. The unpicked pill is white: 4.76:1, which passes.

#### 3. Real screens
- Interviews toolbar, Class picker once a class is picked: `app/staff/interviews/interviews-board.tsx:340`.

#### 4. Fix
`components/kit/list-tools.css:103`
```css
/* before */
.kit-chippick[data-on] { border-color: var(--gf-indigo); background: var(--gf-whisper); }
/* after */
.kit-chippick[data-on] { border-color: var(--gf-indigo); background: var(--gf-whisper); --kit-quiet: var(--gf-quiet-on-tint); }
```
This follows the existing pattern, for example `list-tools.css:42` and `agents-parts.css:24`. A second option is to add `.kit-chippick[data-on]` to the shared selector list at `kit.css:23-24`. Either works. The one-line edit keeps the rule next to the fill.

#### 5. Visible change
Yes. On a ChipPicker with a pick only, the prefix word ("Class", 13px, 400) changes from Slate Quiet `#64748b` (4.23:1 on Lavender Whisper `#f2f0fc`) to Quiet on tint `#566478` (**5.34:1**). The unpicked white pill and the value text ("3 classes", 600) stay as they are.

#### 6. Tests
No test checks the prefix's colour or selects `.kit-sel-pre`/`.kit-chippick`. The nightly axe scan covers it.

### B. label-content-name-mismatch: both ChipPicker triggers

#### 1. Where
`components/kit/list-tools.tsx:504-516`
```tsx
const said = panel.value.length ? summary(panel.value) : (panel.allLabel ?? "All")
...
aria-label={`${panel.label}: ${panel.value.length ? panel.value.join(", ") : said.toLowerCase()}`}
>
  <span className="kit-sel-pre">{panel.label}</span>
  <span className="kit-sel-v">{said}</span>
```

#### 2. Why axe flags it
WCAG 2.5.3 (Label in Name): a control's accessible name must contain its visible words in the same order, so a voice-control user can say what they see. axe joins the visible text of adjacent elements with no space (`visibleVirtual` joins with `''`, axe.js:21351), lower-cases it, splits it into words and looks for them as one unbroken run inside the name (axe.js:30795-30807).

- Nothing picked: the visible text is `"Class"+"All"` → **"classall"**, one word. The name "Class: all" gives the words `class, all`. "classall" is not among them, so the check fails. There is no text node between the two spans.
- Three picked: the visible text is "Class3 classes" → `class3, classes`. The name "Class: KG 1, STD 3, FORM 4" does not contain "3 classes", so it fails twice over.
- One picked: "ClassKG 1" against "Class: KG 1" fails for the same missing space.

The Enrollment year `Select` (`aria-label="Enrollment year"`, visible "Enrollment year 2027") is a combobox. axe skips that role, so it is not one of these findings.

#### 3. Real screens
- Interviews toolbar, Class picker: `app/staff/interviews/interviews-board.tsx:340`. Every state fails.

#### 4. Fix (recommended): a real space between the two words, and a name that starts with what is shown
`components/kit/list-tools.tsx:504-516`
```tsx
// before
  const said = panel.value.length ? summary(panel.value) : (panel.allLabel ?? "All")
...
            aria-label={`${panel.label}: ${panel.value.length ? panel.value.join(", ") : said.toLowerCase()}`}
          >
            <span className="kit-sel-pre">{panel.label}</span>
            <span className="kit-sel-v">{said}</span>
// after
  const said = panel.value.length ? summary(panel.value) : (panel.allLabel ?? "All")
  const list = panel.value.join(", ")
  // The name starts with the words on the pill (WCAG 2.5.3), then lists the picks when the pill only counts them.
  const named = !panel.value.length ? said.toLowerCase() : said === list ? said : `${said}: ${list}`
...
            aria-label={`${panel.label}: ${named}`}
          >
            <span className="kit-sel-pre">{panel.label}</span>{" "}
            <span className="kit-sel-v">{said}</span>
```
The resulting names:

| Picked | Visible | Name | axe |
|---|---|---|---|
| none | Class All | Class: all | pass |
| KG 1 | Class KG 1 | Class: KG 1 | pass |
| KG 1, STD 3, FORM 4 | Class 3 classes | Class: 3 classes: KG 1, STD 3, FORM 4 | pass |

A screen reader user still hears which classes are picked. `.kit-sel` is `display: flex` (`kit.css:658-661`), and a text run of only white space between flex items is not rendered, so the `{" "}` adds no visible space. It only gives axe (and copy-paste) a word break.

Second option: drop `aria-label` so the name comes from the content ("Class 3 classes"). This is simpler, but the screen reader would no longer hear which classes. Not recommended.

#### 5. Visible change
No.

#### 6. Tests
- `tests/unit/kit-list-tools.test.tsx:139-143` must change. The text content gains the space, and the name for several picks gains the summary:
  ```ts
  // before
  expect(screen.getByRole("button", { name: "Class: all" })).toHaveTextContent("ClassAll")
  expect(screen.getByRole("button", { name: "Class: KG 1" })).toHaveTextContent("ClassKG 1")
  expect(screen.getByRole("button", { name: "Class: KG 1, STD 3" })).toHaveTextContent("Class2 classes")
  // after
  expect(screen.getByRole("button", { name: "Class: all" })).toHaveTextContent("Class All")
  expect(screen.getByRole("button", { name: "Class: KG 1" })).toHaveTextContent("Class KG 1")
  expect(screen.getByRole("button", { name: "Class: 2 classes: KG 1, STD 3" })).toHaveTextContent("Class 2 classes")
  ```
- `e2e/interviews-screen.spec.ts:110` `getByRole("button", { name: "Class: KG 1" })`: unchanged name, still passes.

---

## list-toolbar

### A. label-content-name-mismatch
The single ChipPicker on this page (`app/design/_kit/list-tools-parts.tsx:298`, nothing picked: visible "ClassAll", name "Class: all"). Cause, real screen, fix, visible change and tests are the same as **chip-picker B**: one fix covers both pages. The `DateChoice` beside it passes: its visible text "Any date" is inside its name "Registered on: any date". The Enrollment year `Select` is a combobox, which axe does not check here.

### B. landmark-unique: `form`

#### 1. Where
Two `search` landmarks with no name on one page:
- `app/design/design-shell.tsx:98-100`, the design site's top bar (axe's target `form`):
  ```tsx
  <form
    role="search"
    className="ns-search"
  ```
- `components/kit/list-tools.tsx:51`, the kit SearchField in the toolbar:
  ```tsx
  <div role="search" className={cn("kit-search", className)}>
  ```
  CSS: none involved.

#### 2. Why axe flags it
When a page has two landmarks of the same role, each needs a different accessible name, so a screen reader's landmark list can tell them apart. A `search` landmark is named only by `aria-label`/`aria-labelledby`, never by its content, so both are "search" with an empty name.

#### 3. Real screens
- **Interviews**: the staff top bar `app/staff/_new-shell/top-bar-search.tsx:253` (`<div ref={boxRef} role="search" className="ns-search">`, no name) and the kit SearchField `app/staff/interviews/interviews-board.tsx:325`.
- **Agents (staff)**: the same top bar and `app/staff/agents/page.tsx:196` (`<Form … role="search" className="ag-search">`, no name).
- Home is fine: `app/staff/_home/find-family.tsx:216` has `aria-label="Check in a family"`.
- Applicants: I found no second `role="search"` or `<search>` in `app/staff/applicants/`. If its nightly scan names `landmark-unique`, check the target there. The fix below still covers it if the second landmark turns out to be any other unnamed search.

#### 4. Fix (recommended): name the top bars' search landmarks
Each page then has at most one unnamed search landmark (the list's own). The top bars get names a screen reader announces as "Staff app, search" and "Design system, search". The kit SearchField keeps its landmark and its input's label. The names do not contain the inputs' labels, so `getByLabel("Search the …")` still matches one element. Playwright's `getByLabel` matches substrings, and "Staff app" does not contain "Search the staff app".

`app/design/design-shell.tsx:98-100`
```tsx
// before
            <form
              role="search"
              className="ns-search"
// after
            <form
              role="search"
              aria-label="Design system"
              className="ns-search"
```
`app/staff/_new-shell/top-bar-search.tsx:253`
```tsx
// before
    <div ref={boxRef} role="search" className="ns-search">
// after
    <div ref={boxRef} role="search" aria-label="Staff app" className="ns-search">
```
Optional, for consistency (no current collision): `app/(agents)/agents-shell.tsx:45` `<Form action="/students" role="search" aria-label="Agents site" className="ns-search">`.

Options I rejected:
- `aria-labelledby` from the SearchField landmark to its input. `getByLabel` follows `aria-labelledby`, so it matches two elements again, the same problem the brief warned about.
- Removing `role="search"` from the kit SearchField. That fixes Interviews but not the Agents page, and takes away the list search's landmark from screen reader users.

#### 5. Visible change
No.

#### 6. Tests
- `e2e/top-bar-search.spec.ts:23` `page.getByRole("search").locator(".kit-keyhint")` matches by role without a name, so it is unaffected.
- `e2e/home.spec.ts:24`, `home-check-in-search.spec.ts:72`, `check-in-form-family.spec.ts:83`, `record-visit.spec.ts:68` use `getByRole("search", { name: "Check in a family" })`. Unaffected. Playwright's name match is a substring match, and neither "Staff app" nor "Design system" contains "Check in a family".
- `e2e/design-site.spec.ts:124,135`, `new-shell.spec.ts:60`, `top-bar-search.spec.ts:20`, `interview-fee.spec.ts:57` select the inputs (`searchbox`/`combobox` by their own labels). Unaffected.
- `tests/unit/kit-list-tools.test.tsx:29,40` select the SearchField's `searchbox`. Unaffected.

---

## scroll-bar

### 1. Where
`components/kit/card.tsx:51-60`, the `Card fill` body:
```tsx
<div className="kit-card-wrap">
  <section aria-labelledby={...} className={cn("kit-card", className)} data-fill {...props}>
    <div ref={bodyRef} className="kit-card-body">
      {content}
    </div>
    {foot}
  </section>
  <ScrollBar target={bodyRef} />
</div>
```
`components/kit/kit.css:229-232`
```css
.kit-card[data-fill] > .kit-card-body {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 22px 24px; scrollbar-width: none;
}
.kit-card[data-fill] > .kit-card-body::-webkit-scrollbar { display: none; }
```
Demo: `app/design/_kit/save-parts.tsx:43-50`, a filling card "Roles" holding a plain `<ul>` of text. Nothing inside it can take focus.

### 2. Why axe flags it
An element that scrolls must be reachable by keyboard: either it is focusable itself or it holds something focusable. Otherwise a keyboard user cannot scroll it. This body scrolls (`overflow-y: auto`, content taller than the box), is not focusable and holds only text. `ScrollBar` (`components/kit/scroll-bar.tsx`) takes only pointer presses and drags, and is not drawn on touch screens.

### 3. Real screens
`Card fill` is used live in:
- Roles rail: `app/staff/roles/role-rail.tsx:22`, which holds links.
- Role pane: `app/staff/roles/role-pane.tsx:234-237`, which holds checkboxes and a SaveBar foot.

Neither fails axe today, because each holds focusable content. Any future filling card of plain text would fail as the demo does.

### 4. Fix (recommended): the sheet's rule, "in the tab order only while it scrolls"
`components/kit/sheet.tsx:59-90` already has `useScrolls(body)`. It checks `scrollHeight > clientHeight` and watches size (ResizeObserver) and content (MutationObserver). Line 142 then sets `tabIndex={scrolls ? 0 : undefined}`, with the ring at `kit.css:524`. The same approach fits the card body.

1. Move `useScrolls` out of `sheet.tsx` into a shared file, for example `components/kit/use-scrolls.ts`, export it, and import it in both `sheet.tsx` and `card.tsx`. The function body stays the same.
2. `components/kit/card.tsx`:
   ```tsx
   // before
     const bodyRef = useRef<HTMLDivElement>(null)
   ...
           <div ref={bodyRef} className="kit-card-body">
   // after
     const bodyRef = useRef<HTMLDivElement | null>(null)
     const [body, setBody] = useState<HTMLDivElement | null>(null)
     const scrolls = useScrolls(body)
   ...
           <div
             ref={(el) => {
               bodyRef.current = el
               setBody(el)
             }}
             className="kit-card-body"
             tabIndex={scrolls ? 0 : undefined}
           >
   ```
   (`useState` added to the React import. `ScrollBar` keeps `target={bodyRef}`.)
3. `components/kit/kit.css`, after line 232:
   ```css
   .kit-card[data-fill] > .kit-card-body { outline: none; border-radius: inherit; }
   .kit-card[data-fill] > .kit-card-body:focus-visible { box-shadow: inset 0 0 0 3px var(--gf-focus-ring); }
   ```
   `border-radius: inherit` (24px from `.kit-card`, `kit.css:213`) makes the inset ring follow the card's rounded corners. Without it, the card's `overflow: hidden` would clip the ring's corners. The body has no background, so the radius changes nothing else.

Alternative: put the body in the tab order only while it scrolls **and** holds nothing focusable. That avoids an extra Tab stop on the Roles screens, but it is not the sheet's rule (#375). It needs a focusable-descendant query that has to be kept up to date. Not recommended, to keep one rule for every scrolling body.

What changes on real screens: on Roles, when the rail or the pane is long enough to scroll, Tab now stops once on the body before its first link or checkbox. A keyboard user can then scroll it with the arrow keys.

### 5. Visible change
Yes, for keyboard focus only. When a filling card's body scrolls and is reached with Tab, it shows a **3px inset ring in `--gf-focus-ring`, rgb(9 0 187 / 0.47)**, just inside the body's edges, with the card's 24px corners at the top. When a foot (SaveBar) is present, the ring's bottom edge sits just above the foot, with 24px corners too. This is the sheet body's ring. A mouse click shows no ring, because `:focus-visible` does not match on pointer focus of a `div`. Nothing else changes. Where: the scroll-bar demo, the save-bar demo when its card scrolls, the Roles rail and the Role pane when they scroll.

### 6. Tests
- No test selects `.kit-card-body` or counts Tab stops through a filling card. The Tab tests in `e2e/kit.spec.ts:251-273` (the sheet's body), `:384`, `:443`, `e2e/kit-form-parts.spec.ts:465,470` and `e2e/kit-picked-parts.spec.ts:80` do not pass through a `Card fill`. `e2e/staff-roles.spec.ts` and `e2e/roles-v2.spec.ts` press no Tab.
- The sheet's own test (`e2e/kit.spec.ts:251` "a sheet's body is in the tab order only while it scrolls") still passes once `useScrolls` moves, since the behaviour is the same.
- Suggested new e2e: on `/design/parts/scroll-bar`, Tab reaches `.kit-card-body`, and on a filling card that fits, Tab skips it.

---

## search-field

### landmark-unique: `form`
The design site's top bar `<form role="search">` (`app/design/design-shell.tsx:98-100`) and the demo SearchField's `<div role="search">` (`components/kit/list-tools.tsx:51`, demo `app/design/_kit/list-tools-parts.tsx:54`) are both unnamed. Cause, real screens, fix, visible change and tests are the same as **list-toolbar B**: naming the top bars' landmarks fixes both pages. Visible change: no.

---

## search-results

### 1. Where
`components/kit/search-results.tsx:151-168` (rows) and `:191-203` (foot):
```tsx
<div id={row.id} role="option" ... className="kit-sr-row" data-on={row.id === activeId ? "" : undefined} ...>
  ...
  <span className="kit-sr-txt">
    <b>{row.title}</b>
    <small>{row.caption}</small>
  </span>
...
<div className="kit-sr-foot" aria-hidden="true">
  <span><KeyCap size="small">↑</KeyCap><KeyCap size="small">↓</KeyCap>{words.move}</span>
  <span><KeyCap size="small">Enter</KeyCap>{words.open}</span>
  <span><KeyCap size="small">Esc</KeyCap>{words.close}</span>
</div>
```
`components/kit/search-results.css`
```css
.kit-sr-row:hover { background: var(--gf-chrome); }                                   /* 18 */
.kit-sr-row[data-on] { background: var(--gf-whisper); }                               /* 19 */
.kit-sr-txt small { font-size: 12.5px; ... color: var(--kit-quiet, var(--gf-quiet)); } /* 23 */
.kit-sr-foot {                                                                         /* 31-34 */
  ... background: var(--gf-chrome); font-size: 12px; color: var(--kit-quiet, var(--gf-quiet));
}
```
Demo: `app/design/_kit/search-parts.tsx:45,87`. The active row is `kp-sr-a1`, the first applicant.

### 2. Why axe flags it
Normal text needs 4.5:1. Neither tinted surface sets `--kit-quiet`, so the text stays Slate Quiet `#64748b`:
- `#kp-sr-a1 > .kit-sr-txt > small`: the caption (12.5px, 400) on the active row's Lavender Whisper `#f2f0fc`. **4.23:1**, fails.
- `.kit-sr-foot > span:nth-child(1/2/3)`: the words "to move / to open / to close" (12px, 400) on Lavender Chrome `#f8f7fd`. **4.47:1**, fails. axe checks them although the foot is `aria-hidden`, because the text is still on screen.
- Not scanned but the same fault: a **hovered** row's caption on Chrome `#f8f7fd` is also **4.47:1**.

The keycaps pass. They draw `#475569` (`--gf-ink-soft`) on their own white (`key-hint.css:3-5`).

### 3. Real screens
- Staff top bar search results: `app/staff/_new-shell/top-bar-search.tsx:304`. The active row moves with the arrow keys and the pointer, and the foot is shown (`keys` defaults to true, `search-results.tsx:105`).
- Home check-in bar results: `app/staff/_home/find-family.tsx:278`. Same active row and foot.

### 4. Fix
`components/kit/search-results.css:18-19, 31-34`
```css
/* before */
.kit-sr-row:hover { background: var(--gf-chrome); }
.kit-sr-row[data-on] { background: var(--gf-whisper); }
...
  background: var(--gf-chrome); font-size: 12px; color: var(--kit-quiet, var(--gf-quiet));
/* after */
.kit-sr-row:hover { background: var(--gf-chrome); --kit-quiet: var(--gf-quiet-on-tint); }
.kit-sr-row[data-on] { background: var(--gf-whisper); --kit-quiet: var(--gf-quiet-on-tint); }
...
  background: var(--gf-chrome); font-size: 12px; --kit-quiet: var(--gf-quiet-on-tint); color: var(--kit-quiet);
```
(For the foot, `color: var(--gf-quiet-on-tint)` alone does the same. Setting the variable keeps the kit's pattern from `kit.css:20-26`.)

### 5. Visible change
Yes:
- Active row (Lavender Whisper `#f2f0fc`): the caption line under the name (12.5px, 400), for example "AR-2027-0042 · STD 3 · 2027", changes from `#64748b` (4.23:1) to Quiet on tint `#566478` (**5.34:1**).
- Hovered row (Lavender Chrome `#f8f7fd`): the same caption, `#64748b` (4.47:1) → `#566478` (**5.65:1**).
- Foot (Lavender Chrome `#f8f7fd`): the words "to move", "to open", "to close" (12px, 400), `#64748b` (4.47:1) → `#566478` (**5.65:1**). Keycaps unchanged.
- Rows at rest (white), names, group headings and "Show N more" stay as they are.

### 6. Tests
No test checks these colours or selects `.kit-sr-txt small`/`.kit-sr-foot` (grep over `e2e/` and `tests/`). `e2e/top-bar-search.spec.ts` selects rows by role `option` and name, which is unaffected. The nightly axe scan covers it. A hovered-row axe check like the ones at `e2e/kit.spec.ts:158-167` would cover the hover case.

---

## summary-rows

### 1. Where
`components/guided-form/guided-form.css:324`
```css
.gf-offerpill { position: relative; animation: gf-pill-glow 2.4s ease-out 0.4s 3; transition: ... }
@keyframes gf-pill-glow { 0% { box-shadow: 0 0 0 0 rgb(238 115 0 / 0.45); } 70%, 100% { box-shadow: 0 0 0 8px rgb(238 115 0 / 0); } }  /* 327 */
```
Turned off under reduced motion at `guided-form.css:335-337`. Drawn by `OfferPill` (`components/guided-form/controls.tsx:286-301`, class `gf-offerpill`), used in `SummaryRowsCard` at `app/design/_kit/kit-page.tsx:500` (`<OfferPill onClick={() => {}}>TZS 2,500 off</OfferPill>`).

The other parts in the card (`SummaryRow`, `ChangeLink`, `GuidedHead`) have no animation. The card's `data-rise` entrance ends well inside 5 s.

### 2. Why the scan gives up
This is not an axe rule. `finishedMoving` (`e2e/axe.ts:16-24`) polls until no running animation with finite iterations is left, with `expect.poll`'s default 5 s timeout (`playwright.config.ts` sets no `expect.timeout`). The glow: **name `gf-pill-glow`, duration 2.4 s, delay 0.4 s, 3 iterations**, so it ends 0.4 + 3 × 2.4 = **7.6 s** after the pill mounts. The poll gives up before that.

**It is by design, not a defect.** It came with the Admission form redesign (#277, commit 45ed6046): three orange ripples to draw the eye to the offer, turned off for reduced motion. The same pill is live on `/apply`, at the fee row of the summary (`app/apply/questions.tsx:306`).

A note for the owner, not part of the fix: WCAG 2.2.2 (Pause, Stop, Hide) covers motion that starts by itself and lasts more than 5 s. The ripple runs for 7.2 s. Turning it off under reduced motion helps but is not a pause control. Two ripples (4.8 s of motion) would stay under 5 s. That would change what people see on `/apply`, so it is the owner's choice and is listed under Visible changes as optional.

### 3. Real screens
- `/apply` summary, fee row with a discount: `app/apply/questions.tsx:306`. No nightly axe scan opens `/apply` with an offer (grep for `axeProblems` callers: none on apply).

### 4. Fix (recommended): let the scan wait for the longest designed motion
`e2e/axe.ts:15-24`
```ts
// before
/** Waits until every animation that ends has ended (a page's rise, a fade), so colours are read at rest. Endless ones (an illustration's bob) are left running. */
export async function finishedMoving(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0)
}
// after
/**
 * Waits until every animation that ends has ended (a page's rise, a fade), so colours are read at rest. Endless ones (an illustration's bob) are left running.
 * The longest that ends is the Offer pill's glow: 0.4 s delay + 3 × 2.4 s = 7.6 s, so the wait allows 10 s.
 */
export async function finishedMoving(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity).length,
        ),
      { timeout: 10_000 },
    )
    .toBe(0)
}
```
This still catches an animation that never ends or keeps restarting. It costs about 7 s on this one page. The test allows 8 minutes (`e2e/kit.spec.ts:141`), and each page step 30 s (`:142`).

Other options:
- Finish finite animations before scanning: `document.getAnimations().forEach(a => a.effect?.getComputedTiming().iterations !== Infinity && a.finish())`. This is faster, but it would also hide a real "never comes to rest" bug, which the test treats as a finding on purpose (`e2e/kit.spec.ts:151`).
- `page.emulateMedia({ reducedMotion: "reduce" })` for the scan. This removes the motion, but then the scan checks the reduced-motion page instead of the default one.

### 5. Visible change
No, for the recommended fix. It touches only the test helper. The optional two-ripple change is listed under Visible changes.

### 6. Tests
- `e2e/axe.ts` itself. Every caller of `axeProblems`/`finishedMoving` (`e2e/kit.spec.ts`, `kit-form-parts.spec.ts`, `kit-picked-parts.spec.ts`, `applicants.spec.ts`, `home.spec.ts`, `interviews-screen.spec.ts`, `new-shell.spec.ts` and the others listed by `grep -l axeProblems e2e`) gets the longer ceiling. Pages that come to rest sooner return as soon as they do.
- No test selects `.gf-offerpill` or `OfferPill`.

---

## Summary table

| Part | Rule | Visible change | Fix in one line | Files to change |
|---|---|---|---|---|
| answers-change | definition-list | no | The action becomes a second `<dd class="kit-kv-act">`, left out when empty; its CSS rules become `.kit-kv-row > .kit-kv-act` | `components/kit/details.tsx`, `components/kit/kit.css` |
| chip-picker | color-contrast (`.kit-sel-pre`) | yes | `.kit-chippick[data-on]` sets `--kit-quiet: var(--gf-quiet-on-tint)` | `components/kit/list-tools.css` |
| chip-picker | label-content-name-mismatch (×2, ChipPicker buttons) | no | A `{" "}` between the prefix and value spans; name = `Label: <visible summary>[: picks]` | `components/kit/list-tools.tsx`, `tests/unit/kit-list-tools.test.tsx` |
| list-toolbar | label-content-name-mismatch (ChipPicker button) | no | Same fix as chip-picker | same as above |
| list-toolbar | landmark-unique (`form`) | no | Name the top bars' search landmarks: `aria-label="Design system"` / `"Staff app"` | `app/design/design-shell.tsx`, `app/staff/_new-shell/top-bar-search.tsx` (optional `app/(agents)/agents-shell.tsx`) |
| search-field | landmark-unique (`form`) | no | Same fix as list-toolbar | same as above |
| scroll-bar | scrollable-region-focusable (`.kit-card-body`) | yes (keyboard focus ring only) | Share the sheet's `useScrolls`; the card body gets `tabIndex={0}` only while it scrolls, with the sheet's inset ring | `components/kit/card.tsx`, `components/kit/sheet.tsx`, new `components/kit/use-scrolls.ts`, `components/kit/kit.css` |
| search-results | color-contrast (active row caption; foot ×3) | yes | Active and hovered rows and the foot set `--kit-quiet: var(--gf-quiet-on-tint)` | `components/kit/search-results.css` |
| summary-rows | page never comes to rest (`finishedMoving`) | no | `finishedMoving` polls up to 10 s; the Offer pill's designed 7.6 s glow then ends inside it | `e2e/axe.ts` |

## Visible changes

1. **Chip picker with a pick** (pill fill Lavender Whisper `#f2f0fc`, Indigo `#0900bb` line): the prefix word ("Class", 13px, weight 400) changes from Slate Quiet `#64748b` (4.23:1) to Quiet on tint `#566478` (**5.34:1**). The value ("3 classes", 13–16px, 600), the chevron and the unpicked white pill stay as they are. Live: Interviews → Class picker once a class is picked.
2. **Search results, active row** (Lavender Whisper `#f2f0fc`): the caption under the name (12.5px, 400) changes from `#64748b` (4.23:1) to `#566478` (**5.34:1**).
3. **Search results, hovered row** (Lavender Chrome `#f8f7fd`): the same caption changes from `#64748b` (4.47:1) to `#566478` (**5.65:1**).
4. **Search results, foot** (Lavender Chrome `#f8f7fd`, 12px, 400): "to move", "to open", "to close" change from `#64748b` (4.47:1) to `#566478` (**5.65:1**). Keycaps unchanged (`#475569` on white `#ffffff`, 11px 600). Live for 2–4: the staff top bar search popover and the Home check-in bar results.
5. **Filling card (`Card fill`) body, keyboard only**: while its content scrolls, Tab stops on the body and draws a **3px inset ring, rgb(9 0 187 / 0.47)** (`--gf-focus-ring`) just inside the body's edges, following the card's **24px** corners. The ring's bottom edge sits above the foot when a SaveBar is shown. No ring on a mouse click, and no Tab stop when the content fits. Live: Roles rail and Role pane, when they scroll. Design site: the scroll-bar and save-bar demos.
6. *Optional, not needed for the scan (owner's choice for WCAG 2.2.2):* the **Offer pill's orange ripple** (box-shadow 0 → 8px, rgb(238 115 0 / 0.45) → 0, 2.4 s each, after 0.4 s) would run **2 times instead of 3**, 4.8 s of motion instead of 7.2 s. One CSS change at `components/guided-form/guided-form.css:324`: `gf-pill-glow 2.4s ease-out 0.4s 3` → `… 0.4s 2`. Live on `/apply`, at the fee row of the summary.
