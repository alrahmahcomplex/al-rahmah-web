# Area 1: shell, Home, check-in, family

68 findings: **new-part 23**, **variant 19**, **use-kit 7**, **kit-override 3**, **old-part 0**, **behaviour 14**, **layout-part 2**.
No shadcn, lucide or icon `<svg>` is left in this area; the inline `<svg>`s are chart drawings (Spark, Months line, Sources ring). Many smaller kit overrides are folded into the variant that would remove them (each says so).
The biggest gaps: the shell is a catalogued part that lives in `app/staff/_new-shell/` and has no live demo; Home's chart card (seven chart parts) and sparkline exist only on Home; two search comboboxes copy the same behaviour; the money formatter is written about 15 times across the app.

Paths are relative to `al-rahmah-web/`. "kit" means `components/kit` unless named.

## Findings

### Shell (`app/staff/_new-shell/`, `app/staff/layout.tsx`, error, not-found, forbidden, `[...rest]`)

**shell-frame-stage**
- name: Shell frame and stage (the shell as a whole)
- what: The white frame (54px top bar row, sidebar column, rounded stage with its outline drawn above the content, page scroll area with its padding, 1180px page column, `data-stage-fill` pages, the page-rise motion with `data-rise="group"`, phone layout at 860px). It is catalogue part `shell`, but its files sit in `app/staff/`, so a screen or another site (agents, design) imports it from `app/staff/_new-shell/new-shell.tsx`, not from a kit folder. Its demo card (`ShellCard`, `app/design/_kit/kit-page.tsx:925`) is prose only, and that prose says "38px rows, 4px apart" and "38px circles" where DESIGN.md and the CSS say 34px rows, 2px apart.
- where: defined `app/staff/_new-shell/new-shell.tsx:109-420`, `app/staff/_new-shell/new-shell.css:7-23,163-166,217-255,287-309`; used `app/staff/layout.tsx:43`, also by the agents and design sites (`shellApp` prop, `new-shell.tsx:91`).
- styles: `new-shell.css`, prefix `ns-`, about 310 lines in all (frame and stage about 70).
- nearest: shell (catalogued, but outside kit folders)
- verdict: new-part (move into a kit folder, such as `components/kit/shell/` or `components/shell/`, with a live demo card in every state, and correct the demo prose).
- size: L. Three sites depend on it, and the cookies, the measuring code and the props move with it.
- risk: e2e selects `.ns-scroll`, `.ns-vbar`, `.ns-pip`, `.ns-me`, `.ns-sub-link` (`e2e/new-shell.spec.ts:136-304`, `e2e/log-in.ts:52`, `e2e/staff-invites.spec.ts:133`, `e2e/design-site.spec.ts:99,176`). `data-stage-scroll` and `--kit-stage-pt` are read by the guided form (`revealStep`). The catalogue test ties files to parts.

**sidebar-nav**
- name: Sidebar (head, groups, rows, folded rail, fallback list)
- what: Head with the round logo and the brand title; group names (Exo 10.5px uppercase, 62% indigo); 34px pill rows with a 16px icon. Hover: Chrome, and the label rolls up to a second copy of itself (340ms). Current: Whisper, Exo 700. Rows shrink to 24px on short screens, are 44px on touch screens, and fold into circles on a 60px rail with a `title` tooltip. A plain fallback list (`SidebarBoundary`) stands in if it fails. Reduced motion stops the roll.
- where: `app/staff/_new-shell/sidebar.tsx:47-150`; CSS `new-shell.css:27-81,130-161`; used `new-shell.tsx:313-324,368-379`.
- styles: `new-shell.css` `ns-sb`, `ns-head`, `ns-logo`, `ns-name`, `ns-nav`, `ns-group`, `ns-link`, `ns-label`, `ns-roll`, `ns-copy`, `ns-plain`; about 75 lines.
- nearest: shell
- verdict: new-part (a kit sidebar part, shared by the three sites).
- size: M. The width measuring code (`new-shell.tsx:49-78`) reads `.ns-link` and `[data-label]`, so the markup and the measuring move together.
- risk: the folded `title` tooltip goes against the kit README ("Tooltip, not a title alone on an icon button"); changing it changes the folded rail's behaviour.

**sidebar-sections**
- name: A page's sections under its sidebar row
- what: A 30px chevron folds the list. Groups open one at a time inside a Mist line. 32px section rows (40px on touch); the section on screen is marked as the stage scrolls (scroll-spy); a section asked for from another page is remembered and scrolled to; smooth scroll, instant under reduced motion; a "New" badge. Two modes: blocks of one page, or pages of their own.
- where: `app/staff/_new-shell/sidebar-sections.tsx:24-215`, toggle `sidebar.tsx:34-40,101-109`; CSS `new-shell.css:83-128`; used by the design site through `sections` (`new-shell.tsx:97`).
- styles: `ns-link-w`, `ns-chev`, `ns-sub`, `ns-sub-h`, `ns-sub-list`, `ns-sub-link`, about 45 lines.
- nearest: shell (DESIGN.md "A page's sections")
- verdict: new-part (and the scroll-spy as a kit hook).
- size: M. Scroll-spy, the module-level `pendingSection` and router hand-off.
- risk: e2e `design-site.spec.ts` selects `.ns-sub-link[aria-current]`; the module-level `pendingSection` variable is shared state.

**sidebar-resize-remembered**
- name: Sidebar resize handle and remembered sidebar
- what: A 14px `role="separator"` on the stage edge. Drag sets the width between measured limits; arrow keys move it 8px; Home and double-click reset it; End goes to the widest. The 2px indigo line shows at 45% on hover and drag and 47% on focus. Cookies keep the fold and the width, so a reload paints with no jump. The brand title scales from 11px to 14px with the width.
- where: `new-shell.tsx:162-200,253-292,326-343`; `sidebar-width.ts:1-66`; cookies `app/staff/shell-cookies.ts` (read in `layout.tsx:30`); CSS `new-shell.css:257-267`.
- styles: `ns-rz`, about 10 lines.
- nearest: none
- verdict: behaviour (a resizable-edge hook plus the cookie helper, kept with the shell part).
- size: M. Pure maths is already split out (`sidebar-width.ts`); the pointer and keyboard code is inline.
- risk: unit tests on `sidebar-width.ts`; cookie names are read on the server in the layout.

**phone-drawer**
- name: Phone drawer
- what: Up to 860px the sidebar is a 272px drawer from the left: Paper, 28px right corners, Indigo lift, frosted Indigo Night backdrop, 420ms slide. It closes on choosing a row or widening past 860px. Built straight on base-ui `Dialog`, not on the kit `Sheet`.
- where: `new-shell.tsx:202-210,363-382`; CSS `new-shell.css:273-285`.
- styles: `ns-drawer`, `ns-drawer-back`, about 12 lines.
- nearest: sheet (placements centre, side, bottom)
- verdict: variant (`Sheet` gets `placement="start"`, a left drawer with no head or foot; or the drawer stays inside the shell part when it moves).
- size: S. The CSS is small; the focus behaviour comes from base-ui already.
- risk: the drawer holds a second `SidebarContent` with its own sections id (`ns-sections-drawer`).

**sidebar-toggle**
- name: Sidebar toggle (quiet round button with pressed state)
- what: A 40px `RoundButton` restyled by the shell: no outline at rest, Ink Soft icon at 19px, Chrome on hover, a Whisper circle and indigo while `aria-pressed="true"`.
- where: `new-shell.tsx:350-358,383-391`; CSS `new-shell.css:178-182`.
- styles: `.ns .ns-tog` overrides `.kit-round`, 5 lines.
- nearest: buttons (RoundButton)
- verdict: variant (`RoundButton` `quiet` look with a pressed state; it removes a kit override of border, background, colour and icon size).
- size: S.
- risk: none known.

**count-pip**
- name: Count pip on the bell
- what: A 17px orange pill with a white Geist 700 10.5px number and a 2px white ring, on the bell's top-right corner. It hides once the popover opens until more arrive (The One Pip Rule).
- where: `top-bar-parts.tsx:84-88`; CSS `new-shell.css:184-189`.
- styles: `ns-bellw`, `ns-pip`, 6 lines.
- nearest: buttons (RoundButton), chips
- verdict: new-part (a `count` prop on `RoundButton`, or a `Pip` part).
- size: S.
- risk: e2e reads `.ns-pip` text (`new-shell.spec.ts:136,141`).

**person-pill**
- name: Signed-in person's pill
- what: A 40px outlined pill: a 30px indigo circle with initials (Exo 800 12px white), then the name over the role; Whisper on hover and while open; initials only on a phone. It opens the account menu. The initials circle is hand-drawn, though the kit README says "Avatar, not hand-made initials circles". `initials()` is a local helper.
- where: `top-bar-parts.tsx:93-137`; CSS `new-shell.css:191-203,297-298`.
- styles: `ns-me`, about 15 lines.
- nearest: avatars, profile-row (`MenuProfileRow`)
- verdict: new-part (a person pill built on `Avatar`, with an initials helper in the kit).
- size: S.
- risk: e2e clicks `.ns-me` (`e2e/log-in.ts:52`, `staff-invites.spec.ts:133`). `Avatar` has no 30px size (24, 32, 40, 56), so the pill or Avatar changes size.

**bell-popover-states**
- name: Bell popover's loading and empty lines
- what: A plain "Loading…" line (`role="status"`) and "Nothing is waiting." in the bell's popover. DESIGN.md (Empty) asks for the `inbox` illustration when no request waits.
- where: `top-bar-parts.tsx:63-76`; CSS `new-shell.css:207`.
- styles: `ns-pop-line`, 1 line.
- nearest: empty-state, loading-state
- verdict: use-kit (`EmptyState illustration="inbox"` and `LoadingState`, or one compact popover variant if the owner wants it small).
- size: S.
- risk: none.

**popover-scroll-list**
- name: Scrolling list inside a popover
- what: The bell's list scrolls inside the popover once it is taller than the window (`max-height: calc(100dvh - 160px)`, `overscroll-behavior: contain`).
- where: `top-bar-parts.tsx:77-81`; CSS `new-shell.css:206`.
- styles: `ns-requests`, 1 line.
- nearest: popover
- verdict: variant (`Popover` body scrolls itself when tall).
- size: S.
- risk: none.

**top-bar-search-field**
- name: Search field for the top bar and the check-in bar (combobox field with an end slot)
- what: Each screen hand-assembles the search: an `Icon` placed absolutely, a raw `<input className="kit-field" data-size="search">` (Home uses `Field`), the kit's `kit-search-x` Clear button placed by the screen, and a `KeyHint` at the right end that hides on focus and on a phone. The screens change the padding (112px right for the hint, 40px on a phone). The kit `SearchField` cannot be used: it has no `ref`, no combobox props (`role`, `aria-activedescendant`, `aria-expanded`), no `size="search"`, no `onKeyDown`, no `onFocus` or `onBlur`, and no end slot.
- where: `top-bar-search.tsx:253-300`; `app/staff/_home/find-family.tsx:222-269`; CSS `new-shell.css:169-174,300-301`, `app/staff/_home/home.css:40-43`.
- styles: `ns-search`, `ns-search-ic`, `ns-search-keys`, `ns-search-x`, `hm-find-q`, `hm-find-x`; about 12 lines, and they override `.kit-field` padding.
- nearest: search-field, compact-fields, key-hint
- verdict: variant (`SearchField` gets `size`, `ref`, combobox props, `end` slot and key handlers).
- size: M. Two callers with different focus rules.
- risk: the Clear button's `onMouseDown preventDefault` keeps focus in the box; the box must keep it.

**search-combobox**
- name: Live search combobox behaviour
- what: Coded twice: a 200ms pause after the last letter, a server action, an older query's answer dropped, results shown only for the words in the box, arrows through rows, "Show N more" and "Open in…", Enter opens the active row or the first, Esc clears and then leaves, leaving keeps the words, another page empties the box, the active row kept in view.
- where: `top-bar-search.tsx:70-249`; `app/staff/_home/find-family.tsx:51-193`.
- styles: none (logic).
- nearest: search-results (it draws only)
- verdict: behaviour (`useSearchCombobox` beside `SearchResults`).
- size: M. The two differ (Find the family's lookup fallback, 3 rows a group against 5).
- risk: e2e `home-check-in-search.spec.ts` and the top bar search tests cover the timing; the stale-answer rule matters for Enter.

**key-shortcut**
- name: Global key shortcut (Shift+S)
- what: A document keydown listener that focuses a box unless focus is in a text field, text area, select or editable text, with no Ctrl, Meta or Alt held (`isTypingIn`, `isSearchShortcut`).
- where: `top-bar-search.tsx:33-46,115-124`.
- styles: none.
- nearest: key-hint (draws the keys only)
- verdict: behaviour (`useKeyShortcut` in the kit beside `KeyHint`).
- size: S.
- risk: unit test on `isSearchShortcut`.

**results-anchor**
- name: Results panel anchored under its box
- what: The top bar measures its box and portals `SearchResults` to `document.body` with `position: fixed`: at least 560px wide, 16px from the window's edge, the window less 24px on a phone, and a max height to the window's bottom. It re-measures on resize and through a `ResizeObserver`. Home places the same part absolutely under its bar instead (`.hm-results`).
- where: `top-bar-search.tsx:150-170,301-320`; `find-family.tsx:277-295`; CSS `home.css:46`.
- styles: `hm-results`, 1 line, plus an inline style.
- nearest: search-results, popover
- verdict: behaviour (`SearchResults` takes an `anchor` and places itself).
- size: S.
- risk: z-index layering (`.ns-results { z-index: 60 }`, `.hm-top { z-index: 5 }`).

**search-results-overrides**
- name: Screens hiding parts of SearchResults on a phone
- what: Both screens hide the kit's key foot (`.kit-sr-foot`) under 860px, and Home also hides the row end (`.kit-sr-end`, the Family tag) and sets the max height.
- where: `new-shell.css:300`; `home.css:138-139`.
- styles: 2 rules that override `.kit-sr-*`.
- nearest: search-results
- verdict: kit-override (SearchResults should drop its keys on a phone itself, with a prop for the row end).
- size: S.
- risk: none.

**stage-scroll-memory**
- name: Stage scroll kept per history entry, and focus after a page change
- what: Each history entry keeps its stage scroll position under a key in `history.state`. A new page starts at the top, Back returns to the place, retried each frame until the content is tall enough. After a navigation the stage takes focus (not on the first page).
- where: `scroll-memory.ts:1-26`; `new-shell.tsx:212-251`.
- styles: none.
- nearest: shell
- verdict: behaviour (a shell hook).
- size: S.
- risk: e2e `new-shell.spec.ts:301-304` checks focus; it relies on Next's `__NA` state passing through.

**scroll-to-anchor**
- name: Scroll to the address's #anchor after the page draws
- what: A component that scrolls to the element named by the hash once the page is drawn, used by pages the top bar search opens at an anchor.
- where: `scroll-to-anchor.tsx:13-29`; anchors `search-anchors.ts:1-13`; used on the Fee schedule, Seats, and Staff and roles (outside this area).
- styles: none.
- nearest: none
- verdict: behaviour (a kit hook or shell export).
- size: S.
- risk: none.

**page-notice-error**
- name: Page notice and page error states
- what: A `PageHeader`, then a row of actions ("Back to the staff area", "Try again"), then for errors a monospace "Reference: …" line in Slate Quiet. Used by the error, forbidden and not-found pages.
- where: `page-states.tsx:9-34`; used `app/staff/error.tsx:17`, `not-found.tsx:8`, `forbidden.tsx:7`, `[...rest]/page.tsx:15`, and by many pages that return `StaffNotFound` or `StaffForbidden`; CSS `new-shell.css:270-271`.
- styles: `ns-state-act`, `ns-state-ref`, 2 lines.
- nearest: empty-state, page-header
- verdict: new-part (a kit "page state" with an optional reference line).
- size: S.
- risk: none.

**brand-lockup**
- name: Round logo and brand lockup
- what: The 36px round logo (`next/image` of `/brand/logo-round.png` with a thin Indigo Line) beside "Al-Rahmah Complex" over the app's subtitle, centred on the logo. Drawn twice in the shell (sidebar head and bare shell). The same round logo image is placed by hand in `components/brand/brand-top-bar.tsx:63` and `components/kit/top-bar-home-or-back.tsx:52`. No brand part exports it (`LogoMark` is the emblem without the circle).
- where: `sidebar.tsx:62-68`; `bare-shell.tsx:18-24`; CSS `new-shell.css:30-45,212-214`.
- styles: `ns-logo`, `ns-name`, `ns-brand`, about 18 lines.
- nearest: none (brand has LogoMark only)
- verdict: new-part (`RoundLogo` and `BrandLockup` in `components/brand`).
- size: S.
- risk: the sidebar width code measures `.ns-name` and its `b` (`new-shell.tsx:61-63`).

**page-rise**
- name: Page-change rise
- what: Each top-level block rises 10px and fades in over 460ms, staggered 0, 50, 100 and 140ms; a page marks a container `data-rise="group"` for 0, 70, 130 and 180ms. Off under reduced motion and `html.rm`. Only Home uses `data-rise`.
- where: `new-shell.css:241-252,304-309`; `app/staff/page.tsx:110`.
- styles: about 12 lines.
- nearest: shell
- verdict: behaviour (documented as part of the shell's motion; no kit page names the `data-rise` hook).
- size: S.
- risk: it animates every page's top blocks, including `data-stage-fill` blocks.

**use-hydrated**
- name: "Running in the browser" flag
- what: `useSyncExternalStore(noSubscribe, () => true, () => false)` written in each place that must render differently before hydration.
- where: `new-shell.tsx:37,147`; `app/staff/check-in/new/register-students.tsx:164-170`; same pattern in `components/kit/calendar.tsx:37`, `app/design/_kit/kit-page.tsx:105`.
- styles: none.
- nearest: none
- verdict: behaviour (`useHydrated` in the kit).
- size: S.
- risk: none.

**new-badge**
- name: "New" badge
- what: A small Orange Tint pill with Sunrise Deep Geist 600 9.5px words, after a sidebar section's name.
- where: `sidebar-sections.tsx:140,186`; CSS `new-shell.css:121-124`.
- styles: `.ns-sub-link em`, 4 lines.
- nearest: chips (`Tag tone="wait"` has the same colours at 24px)
- verdict: variant (`Tag` `size="small"`).
- size: S.
- risk: none.

### Home (`app/staff/page.tsx`, `app/staff/loading.tsx`, `app/staff/_home/`)

**date-eyebrow**
- name: Date eyebrow line
- what: Today's date above Home, Exo 700 italic 13px, uppercase, 0.06em, Sunrise Deep. It is not a type role in DESIGN.md's Hierarchy.
- where: `app/staff/page.tsx:117`; CSS `home.css:12-15`.
- styles: `hm-date`, 4 lines.
- nearest: type
- verdict: new-part (a type role and a small `Eyebrow` part).
- size: S.
- risk: none.

**check-in-bar**
- name: Check-in bar (search bar with a label and an action)
- what: A 56px Paper pill with the Card shadow. Inside: a leading "Check in a family" label with its icon and a divider (label hidden on a phone), a borderless compact field, the Clear ×, and a small ghost "Find the family". The whole bar takes the indigo ring on `:focus-within`; an error line under it; the results under it. It strips the kit field's border, shadow, background and height.
- where: `find-family.tsx:215-297`; CSS `home.css:21-43,140-141,145`.
- styles: `hm-find`, `hm-find-bar`, `hm-find-l`, `hm-find-q`; about 25 lines, overriding `.kit-field`, `.kit-fieldwrap`, `.kit-btn`.
- nearest: search-field, fields
- verdict: new-part (a "search bar with an action" built on the SearchField variant above; it removes the Field override).
- size: M.
- risk: e2e `home-check-in-search.spec.ts`; the button's `onMouseDown preventDefault` keeps the list open.

**tall-button**
- name: Tall 56px button that can wrap
- what: Screens make kit buttons taller: Register students at 56px with a 17px label filling 300px (`.hm-reg .kit-btn`); the finished screen's two ghost buttons at 56px or more, 22px corners, words that wrap (`.rs-done-two .kit-btn`); the Activity log's small buttons wrapping on a phone (`.al-a .kit-btn`); the check-in bar's button at 13px on a phone.
- where: `register-button.tsx:121-125`; `register-students.tsx:1135-1159`; `activity-list.tsx:127-133`; CSS `home.css:48,145`, `register.css:38-40`, `activity.css:20,37`.
- styles: 4 rules overriding `.kit-btn` size, radius, font and wrapping.
- nearest: buttons
- verdict: variant (`Button` `size="tall"` (56px) and a `wrap` prop; removes four kit overrides).
- size: S.
- risk: test `tests/unit/register-all-interviews.test.tsx` touches the finished screen.

**folding-fab**
- name: Register students that folds into a floating round button
- what: When its place scrolls out of view, the 56px Register students button flies (rAF, ease-out, 420ms, 380ms back) into a 48px orange round plus in the stage's right gutter (bottom right, 56px, on a phone), and unfolds when its place returns. An IntersectionObserver on the stage scroller drives it; it swaps with no motion under reduced motion. Home widens the stage's right padding to 76px for the gutter (`.ns-scroll:has(.hm)`), which changes the shell from a screen.
- where: `register-button.tsx:24-136`; CSS `home.css:4-7,112-126,142`.
- styles: `hm-fab`, `hm-reg`, about 18 lines, and the shell override.
- nearest: buttons
- verdict: new-part (a floating action button with the fold behaviour, plus a shell `gutter` option).
- size: M. Animation timing and the portal into `.ns-stage`.
- risk: it finds `.ns-stage` and `[data-stage-scroll]` by selector; frame-timing; `hm-fab` hand-writes the Go button's colours (white on orange).

**stat-card-reveal-action**
- name: Stat card action that shows on hover
- what: The Reset round button beside the calendar shows only on card hover or keyboard focus (fade and scale from 0.85), and always on a touch screen. Its selector reaches into `.kit-stat`.
- where: `stat-card.tsx:104`; CSS `home.css:61-66`.
- styles: `hm-stat-reset`, 6 lines, reading `.kit-stat:hover`.
- nearest: stat-card
- verdict: variant (`StatCard` takes `revealActions` or a second `quietActions` slot).
- size: S.
- risk: none.

**sparkline**
- name: Sparkline (7-day line)
- what: A smooth monotone curve over 7 days with a soft violet glow, a dot a day and a stronger indigo last dot, and the day's number in a small tip on hover. Spoken as one `role="img"` label. The kit's StatCard demo says "Home puts its 7-day line at the bottom", but the line is not in the kit.
- where: `stat-card.tsx:12-48`; maths `spark.ts:1-59`; CSS `home.css:68-87`.
- styles: `hm-spark`, `hm-tip`, about 20 lines.
- nearest: stat-card
- verdict: new-part (`Spark` in the kit, shown in the stat card demo).
- size: S. Maths is pure and tested.
- risk: unit tests on `spark.ts`.

**chart-tooltip**
- name: Chart tooltip (number over words)
- what: A light tooltip anchored over a chart mark: the number in bold Indigo Night over a quiet line, kept inside the card, held open while the pointer moves onto it (WCAG 1.4.13), shown on keyboard focus, Esc hides it. `useChartTip` does the placing. The CSS says it copies "the light kit tooltip's look", and the sparkline's `hm-tip` is a third copy.
- where: `chart-card.tsx:126-131,136-191`; `stat-card.tsx:40-44`; CSS `chart.css:133-139`, `home.css:83-87`.
- styles: `hm-ch-tip`, `hm-tip`, about 12 lines.
- nearest: tooltips
- verdict: variant (`Tooltip` anchored to a point, with a two-line form, and the hover-persist rule).
- size: M.
- risk: none.

**chart-grid-axis**
- name: Chart grid and axis
- what: Light Mist scale lines from top to 0 with their numbers on the left (`niceScale`), and the labels under the marks. On a card under 520px wide the labels stand up and hang from the axis.
- where: `chart-card.tsx:195-220`; maths `charts.ts:243`; CSS `chart.css:26-40,143-157`.
- styles: `hm-ch-plot`, `hm-ch-grid`, `hm-ch-xw`, `hm-ch-x`, about 20 lines.
- nearest: none
- verdict: new-part (a kit chart frame).
- size: M.
- risk: none.

**chart-columns**
- name: Column chart (Classes)
- what: A thin indigo column per class, 4px top corners, focusable with the tooltip, 80% opacity on hover or focus.
- where: `chart-card.tsx:225-249`; CSS `chart.css:66-73`.
- styles: `hm-ch-cols`, `hm-ch-col`, `hm-ch-bar`, 8 lines.
- nearest: none
- verdict: new-part.
- size: S once the frame exists.
- risk: e2e axe check on `.hm-chart` (`home.spec.ts:298`).

**chart-line**
- name: Line chart with glow (Months)
- what: A smooth indigo line with a violet glow, a dot a month; the month still running is a lighter dot that the line runs into dashed; hit columns with a vertical guide; the dot grows when hovered or focused.
- where: `chart-card.tsx:251-300`; maths `charts.ts:223`; CSS `chart.css:42-64`.
- styles: `hm-ch-area`, `hm-ch-glow`, `hm-ch-stroke`, `hm-ch-hits`, about 22 lines.
- nearest: none
- verdict: new-part.
- size: M.
- risk: as above.

**chart-status-bars**
- name: Horizontal bar list (Status)
- what: A bar per status that fades in from the left with its number past its end; Declined is lighter.
- where: `chart-card.tsx:302-318`; CSS `chart.css:75-85,159`.
- styles: `hm-ch-rows`, `hm-ch-run`, about 10 lines.
- nearest: none
- verdict: new-part.
- size: S.
- risk: none.

**chart-seat-capsules**
- name: Seat capsules and their key
- what: Each capsule is a class; the seats held stack up from its foot (paid in full, then partial payment), with "N free" or a red "Full" over it. The words stand up on a narrow card. A key below it shows Paid in full, Partial payment and Free.
- where: `chart-card.tsx:97-115,320-352`; CSS `chart.css:20-22,87-102,154`.
- styles: `hm-ch-caps`, `hm-ch-cap`, `hm-ch-track`, `hm-ch-stack`, `hm-ch-key`, about 20 lines.
- nearest: none
- verdict: new-part (a capsule chart and a `ChartKey` legend).
- size: M.
- risk: none.

**chart-ring**
- name: Donut ring with its legend (Sources)
- what: A ring of slices with small round corners, a drop shadow and the total in Exo 800 34px in the middle, and a legend list beside it (shade, name, count, percent) whose rows light Whisper when focused or hovered.
- where: `chart-card.tsx:354-383`; maths `charts.ts:150-222`; CSS `chart.css:104-131`.
- styles: `hm-ch-ring`, `hm-ch-rw`, `hm-ch-arc`, `hm-ch-slice`, `hm-ch-total`, `hm-ch-legend`, about 28 lines.
- nearest: none
- verdict: new-part.
- size: M.
- risk: the `--gf-chart-*` tokens exist only for this.

**chart-card-overrides**
- name: Chart card's changes to Card and TabSwitch
- what: The chart card takes `Card` with its own padding (18px × 20px) and no shadow, and changes the TabSwitch: the track stops flexing, the panel flexes, and the tab words drop to 11.5px with 2px padding on a narrow card.
- where: `chart-card.tsx:44-52`; CSS `chart.css:8-13,146`.
- styles: rules on `.kit-track`, `.kit-tabpanel`, `.kit-track-tab` and the card.
- nearest: cards-chips, tabs
- verdict: kit-override (Card loses its shadow and padding; Tabs get a smaller label size. Needs a `Card` "flat" or "chart" look and a `TabSwitch` `fill` and `compact` option).
- size: S.
- risk: e2e axe on `.hm-chart`.

**year-pick**
- name: Admission year picker on the chart card
- what: The kit `Select` at its field size, narrowed by the screen (`width: auto`, its own padding), at the card's bottom right. The kit already has the year chip, `Select size="chip"`, "a choice at a card's top right… the agents' admission year on Home".
- where: `chart-card.tsx:67-95`; CSS `chart.css:18-19`.
- styles: `hm-ch-year`, `hm-ch-yearpick`, 2 lines overriding the Select pill.
- nearest: year-chip
- verdict: use-kit (`Select size="chip"`; whether it sits bottom right or top right is the owner's call).
- size: S.
- risk: e2e for the year switch (#518).

**chart-empty-line**
- name: "No applicants for {year} yet." line
- what: A plain Ink Soft line inside the chart card when the year has no applicant.
- where: `chart-card.tsx:53`; CSS `chart.css:9`.
- styles: `hm-ch-none`, 1 line.
- nearest: empty-state
- verdict: variant (`EmptyState` gets a compact, text-only form for inside a card; at 150px the illustration is too large here).
- size: S.
- risk: none.

**quick-action-tile**
- name: Quick action tile
- what: A link tile: Paper, 22px corners, Line Soft outline, a 40px Whisper disc with the featured icon, title over caption, a chevron. Hover: Line Strong outline, a 2px rise and the Card shadow (no rise under reduced motion); a focus ring. Laid out in `Bento columns={3}`.
- where: `quick-actions.tsx:14-34`; used `app/staff/page.tsx:138`; CSS `home.css:89-105`.
- styles: `hm-q`, `hm-q-disc`, `hm-q-text`, `hm-q-chev`; about 16 lines.
- nearest: list-row, link-rows
- verdict: variant (`ListRow` `tile`, a boxed link row; or a `LinkTile` part).
- size: S.
- risk: none.

**note-title-list-actions**
- name: Note with a title, a list and actions
- what: A `Note` holding a bold title, a list of lines and a row with a small ghost Dismiss button and an error line. The custodian sheet does the same with Tailwind `block` spans for a list inside a Note.
- where: `notices.tsx:14-50`; `app/staff/family/custodian-sheet.tsx:204-213`; CSS `home.css:107-110`, `family.css:38`.
- styles: `hm-notices-*` 3 lines, `fam-left`, and Tailwind `block`.
- nearest: note
- verdict: variant (`Note` takes `title`, list items and `actions`).
- size: S.
- risk: the notices are "until they have a prototyped place" (`notices.tsx:7`), so the owner may move them.

**activity-log-list**
- name: Activity log list (a timeline in columns)
- what: A five-column list (Time, icon, Task, Details, Next) with quiet column headings; the thread line between icon discs; each row hovers Chrome and opens a side sheet (row click and a real button for the name); an action button at the end; ten a page with `Pagination`; at 760px the columns fold under the task. Its skeleton is four 44px blocks in the card.
- where: `activity-list.tsx:96-186`; skeleton `activity-log.tsx:27-37`; CSS `activity.css:1-40`.
- styles: `al-*`, about 35 lines.
- nearest: timeline, table, list-row
- verdict: new-part (a kit "log list": `Timeline` with columns, a row that opens and an action; or `Table` with an icon column and a thread).
- size: M.
- risk: e2e `home-activity.spec.ts`; the row has a click handler on the `li` plus an inner button, so the focus and click model moves with it.

**activity-card-overrides**
- name: Activity log's changes to Card and Pagination
- what: The card gets its own padding (20px 22px 16px) and the caption a new bottom margin. The pagination is centred with a Mist top line.
- where: CSS `activity.css:4-5,21`.
- styles: rules on `.kit-card.hm-al`, `.kit-card-cap`, and the `al-pg` class on `Pagination`.
- nearest: cards-chips, pagination
- verdict: kit-override (changes the card's padding and spacing; part of the log list part when it moves).
- size: S.
- risk: none.

**date-helpers-duplicate**
- name: Date helpers written again
- what: `addDays` and `mondayOf` in Home's `stats.ts` repeat `components/kit/dates.ts:94,101`. `stat-card.tsx` imports `mondayOf` from `stats.ts`.
- where: `app/staff/_home/stats.ts:13-23`; used `stat-card.tsx:9,88`.
- styles: none.
- nearest: form-parts (kit `dates.ts`)
- verdict: use-kit (`addDays` and `mondayOf` from `components/kit/dates.ts`, exported from the kit index).
- size: S.
- risk: unit tests on `stats.ts`.

**display-formatters**
- name: Display formatting helpers
- what: Money, counts, lists and dates for display are written screen by screen. Money: `` `TZS ${n.toLocaleString("en-US")}` `` in `check-in/new/model.ts:439`, `check-in/new/questions.tsx:1118` (inline again), `agents/discount-outcome.ts:11`, `agents/fee-impact.tsx:9`, `applicants/[id]/interview-outcome.ts:98`, `applicants/[id]/referral-outcome.ts:9`, `applicants/[id]/fee-edit.tsx:25`, `applicants/[id]/sibling-actions.ts:69`, `apply/questions.tsx:51`, `discount-code/copy.ts:334`, `app/design/_kit/overlays.tsx:46` and more, beside `fees/format.ts` `formatShillings` (used by Family). Other helpers: `plural`, `count`, `list` (`lib/sibling-sentences` and `check-in/new/model.ts`), `firstWord`/`firstOf` (three copies: `family/page.tsx:20`, `family/student-card.tsx:301`, `check-in/new/model.ts`), and the date words `homeDate`, `shortDay`, `shortRange` (`_home/stats.ts:33-49`), `shortDate`, `longDate`, `timeOf`, `dayOf` (`_home/activity.ts:45-76`; `longDate` used by `check-in/[id]/page.tsx:23`), `dayLabel` (`_home/check-in-search.ts:32`), `displayPhone`, and `initials` (`top-bar-parts.tsx:94`).
- styles: none.
- nearest: none
- verdict: behaviour (one `format` module beside the kit: money, counts, lists, names, dates).
- size: M. Many callers across areas; some copies round with `Math.round` and some do not.
- risk: tests compare exact strings; a single formatter must keep the output the same.

**latest-answer-wins**
- name: Latest answer wins (debounced lookups and stale answers)
- what: Each screen keeps its own ticket counter so an older server answer cannot overwrite a newer one: the Activity log's pages (`asked`, plus retries when the log shrinks), the custodian phone lookup (400ms pause, `latest`), the Discount code check (`attempt`), interview registration (`round`), and the two search boxes.
- where: `activity-list.tsx:46-84`; `check-in/new/questions.tsx:622-642,1017-1060`; `check-in/new/interview-sheet.tsx:26,48-65`; `top-bar-search.tsx:97-113`; `find-family.tsx:67-81`.
- styles: none.
- nearest: none
- verdict: behaviour (`useLatest` or `useDebouncedLookup` hook).
- size: S.
- risk: each caller has its own edge rules (Activity's shrink retries); keep them.

### Check-in and Register students (`app/staff/check-in/`)

**back-pill**
- name: "‹ Home" / "‹ Back" pill above a sub-page
- what: A small ghost `ButtonLink` with the back icon, restyled to 40px, 8px left padding and a Paper background, at the top left of a page that opens "in place" on Home. Three copies under two class names.
- where: `check-in/new/page.tsx:37`, `check-in/[id]/page.tsx:63`, `family/page.tsx:72`; CSS `register.css:5`, `family.css:3`.
- styles: `rs-home`, `fam-back`, two identical lines overriding `.kit-btn`.
- nearest: buttons, top-bar-swap, page-header (trail)
- verdict: variant (`ButtonLink` back look, or `PageHeader` `back` prop; removes the override).
- size: S.
- risk: none.

**year-band**
- name: "Joining in 2027 · Change Year" band
- what: A Whisper band with 18px corners: the calendar icon, the year in words, and a "Change Year" text link at its end that opens two year tiles. It wraps and centres under 380px. The CSS says it copies the Admission form's year line.
- where: `check-in/new/questions.tsx:186-195`; CSS `register.css:16-20`.
- styles: `rs-year`, 5 lines.
- nearest: note (info tone), summary-rows
- verdict: variant (`Note` gets an end action and a no-line look; or a guided-form "fact with Change" part shared with the Admission form).
- size: S.
- risk: none.

**live-preview-line**
- name: Live preview line ("Student's full name: …")
- what: A polite live line under the name boxes that shows the full name as it is built, empty until there is one. Written in three places with two class names, one of them the kit demo itself.
- where: `check-in/new/questions.tsx:145-151`; `family/name-sheet.tsx:284-290`; `app/design/_kit/place-parts.tsx:46`; CSS `register.css:11-13`, `family.css:36`.
- styles: `rs-live`, `fam-live`, about 4 lines.
- nearest: names-codes, guided-form (`Hint`)
- verdict: variant (`StudentNameBoxes` shows its own preview through a `preview` prop, or `Hint live`).
- size: S.
- risk: e2e reads the text in register and family tests.

**compare-pair**
- name: Two values side by side
- what: A box with an indigo outline and 20px corners, split by a dashed line: a quiet label over a name on each side. It shows two fathers' names in the typo and mismatch sheets.
- where: `check-in/new/questions.tsx:501-513`, used `:521,581`; CSS `register.css:23-27`.
- styles: `rs-cmp`, 5 lines.
- nearest: sections-kv
- verdict: new-part.
- size: S.
- risk: the sibling screens in Applicants may show the same comparison (see Cross-area notes).

**text-link-target**
- name: Text link with a full tap target
- what: A `TextLink` centred in its column with a 44px minimum height and 14px padding ("Not known yet", "Their WhatsApp number is different").
- where: `check-in/new/questions.tsx:434,841`; CSS `register.css:9`.
- styles: `rs-nk`, 1 line overriding `.kit-link`.
- nearest: buttons (TextLink)
- verdict: variant (`TextLink` `block`, a centred 44px target).
- size: S.
- risk: none.

**table-two-line-cell**
- name: Table cell with a title over a caption, and a smaller table
- what: The fee table puts a bold name over a quiet detail line in a cell and sets the whole table to 13.5px.
- where: `check-in/new/questions.tsx:1122-1157`; CSS `register.css:30-32`.
- styles: `rs-fees`, 3 lines overriding the kit table's font size and cell content.
- nearest: table
- verdict: variant (`Table` gets a `compact` size and a two-line cell helper; removes the font-size override).
- size: S.
- risk: e2e reads the fee table in register tests.

**interview-row**
- name: Row in the Register for interview sheet
- what: A hand-made row: the name (Exo 800 italic 17px indigo) over class and number, and a button or the green chip at the end, with Mist lines between rows. `ListRow` (title, caption, trailing) draws the same shape in the kit's Row title style. Its Exo name goes against the Geist Work Rule (names are Geist).
- where: `check-in/new/interview-sheet.tsx:159-187`; CSS `register.css:41-46`.
- styles: `rs-iv-list`, `rs-iv-row`, `rs-iv-tx`, `rs-iv-act`, about 7 lines.
- nearest: list-row
- verdict: use-kit (`ListRow` with `trailing`).
- size: S.
- risk: `e2e/register-students.spec.ts:497` and `tests/unit/register-all-interviews.test.tsx` select `.rs-iv-row`.

**tag-with-icon**
- name: Tag with an icon ("Registered for interview")
- what: `RegisteredChip` (a green `Tag` with a check icon) is defined twice. Each copy fixes the gap, and one shrinks the icon to 14px with screen CSS.
- where: `check-in/new/interview-sheet.tsx:115-122`, used `:170`, `register-students.tsx:1109`; `family/student-card.tsx:48-55`, used `:148`; CSS `register.css:46-47`, `family.css:15`.
- styles: `rs-iv-chip`, `fam-iv`, 3 lines.
- nearest: chips
- verdict: variant (`Tag` `icon` prop; one shared chip).
- size: S.
- risk: none.

**form-draft**
- name: Form draft kept in the tab
- what: The form's answers are saved to `sessionStorage` under the staff member's key (one per family at check-in) on every change, read back on load, and cleared on finish. Another staff member's draft is dropped. Every access is wrapped so the form works without storage.
- where: `check-in/new/draft.ts:1-77`; `register-students.tsx:15,172-191,234-236`.
- styles: none.
- nearest: none (the Admission form keeps its own draft, outside this area)
- verdict: behaviour (`useFormDraft` in the guided form).
- size: S.
- risk: it holds family names and phones; the drop-others rule is a privacy rule and must move with it.

**choice-answer-on-pick**
- name: A choice that answers on a tap, and again after Change
- what: Picking a tile waits `PICK_MS` (240ms) so the chosen tile shows, then folds. `again()` makes pressing the already-chosen radio answer again after Change. It is written per question and copied into the kit demo.
- where: `check-in/new/questions.tsx:73,98-103,235,256,468,535,932,965,976,1080`; `app/design/_kit/guided-demo.tsx:350`.
- styles: none.
- nearest: selectors (`ChoiceTiles`), guided-form
- verdict: behaviour (`ChoiceTiles` `answerOnPick` with the delay and re-pick built in).
- size: S.
- risk: e2e guided-form timing.

**focus-after-reveal**
- name: Focus a field once its reveal has opened
- what: Timers (320ms and 330ms) move focus to the next box after a `GuidedReveal` opens, cancelled when staff focus another box themselves (`onFocusCapture`).
- where: `check-in/new/questions.tsx:311-320,346-352,755-765,780-783,845`.
- styles: none.
- nearest: guided-form (`GuidedReveal`)
- verdict: behaviour (`GuidedReveal` `focusOnOpen` that waits for its own fold).
- size: S.
- risk: the timings match the fold token; if the fold changes, the delay must follow.

**flag-lead**
- name: Country flag in the type-ahead field
- what: `const flag = (c) => <span className="gf-flag">{countryFlag(c)}</span>` is written in each caller to put a flag at the front of the country field and its options.
- where: `check-in/new/questions.tsx:85,414-415`; `family/detail-sheets.tsx:17,295`; `applicants/[id]/father-school.tsx:160,339`; `app/design/_kit/place-parts.tsx:21`.
- styles: uses guided-form's `.gf-flag`.
- nearest: type-ahead
- verdict: variant (`TypeAheadField` `flags` prop, or a `CountryFlag` export).
- size: S.
- risk: none.

**previous-school-fields**
- name: Previous school fields
- what: The school's name in capitals, then Private or Public, then the region type-ahead (Outside Tanzania pinned), then the country type-ahead with flags, an old-school-abroad note and "Not known yet", each revealed in turn with focus moving on. Built three times: the check-in question, the Family sheet and the Applicants sheet.
- where: `check-in/new/questions.tsx:273-441`; `family/detail-sheets.tsx:160-307`; `applicants/[id]/father-school.tsx` (outside this area).
- styles: `rs-col`, `fam-form`, `fam-q`, `fam-left`, and kit parts.
- nearest: type-ahead, names-codes
- verdict: new-part (a guided-form `PreviousSchoolFields`).
- size: M. Three copies with small differences in the rules.
- risk: the save rules differ per caller (check-in versus record edit); tests cover each.

**note-field-textarea**
- name: Long note typed in a one-line field
- what: The mismatch sheet asks for the proof note (up to 1000 characters) in a compact one-line `Field`.
- where: `check-in/new/questions.tsx:594-610`.
- styles: none.
- nearest: form-parts (`TextArea`)
- verdict: use-kit (`TextArea`).
- size: S.
- risk: e2e types into it by its label.

### Family (`app/staff/family/`)

**record-card-head**
- name: Student card head (avatar, name, number, chips)
- what: A `<section className="kit-card">` (the kit class used by hand, not `Card`) whose head is a 40px `Avatar` with the first initial, the name as an h2 in Exo 800 italic 18px indigo, the Admission Number in quiet tabular figures, and the status chip and the Registered chip on the right, wrapping.
- where: `family/student-card.tsx:137-150`; CSS `family.css:9-14`.
- styles: `fam-s`, `fam-sh`, `fam-sh-tx`, `fam-sh-name`, `fam-sh-chips`, about 6 lines.
- nearest: cards-chips, page-header
- verdict: new-part (a `Card` head with a leading avatar and trailing chips; the page then uses `Card`, not the raw class).
- size: S.
- risk: the applicants record may draw a similar head (see Cross-area notes).

**contact-block**
- name: Contact block (custodian with numbers)
- what: Each custodian: the user icon, the name, "· relationship", and a 13px Change link at the end; "Custodian of …" in quiet text; the phone icon with the numbers in tabular figures; Mist lines between blocks; then "Brought on the visit by". The card's title rule is overridden for the first block.
- where: `family/custodians-card.tsx:36-79`; CSS `family.css:18-28`.
- styles: `fam-c`, `fam-c-t`, `fam-c-p`, about 10 lines, one of them overriding `.kit-card-title + …` and `.kit-link` size.
- nearest: list-row, sections-kv
- verdict: new-part (a contact row: person, relationship, phones, action).
- size: S.
- risk: e2e `family-page.spec.ts` reads it by text.

**total-band**
- name: Total band
- what: A peach band (Chip Peach and its ink) with 18px corners: "Total" on the left and the amount at 17px on the right, under the fee rows.
- where: `family/page.tsx:116-121`; CSS `family.css:31-32`.
- styles: `fam-tot`, 2 lines.
- nearest: table (`total` row), list-row
- verdict: new-part (or a `total` slot on a list of rows).
- size: S.
- risk: it borrows the Interviewed chip's colours for a total, which the owner may want changed.

**kv-empty-value**
- name: "Not recorded yet" value in a key-value list
- what: An empty answer shows in two ways in one list: a quiet span (`fam-quiet`) for Boy or girl and "Not asked below STD 2", a Line tag for the father.
- where: `family/student-card.tsx:39,107,110`; CSS `family.css:16`.
- styles: `fam-quiet`, 1 line.
- nearest: sections-kv, answers-change
- verdict: variant (`KeyValueList` item `empty` with one look).
- size: S.
- risk: none.

**sheet-quiet-label**
- name: Quiet label for a question in a sheet
- what: A 14px quiet line used as a fieldset legend or a label above a type-ahead in the Family sheets. The guided form's `Hint` draws this role.
- where: `family/custodian-sheet.tsx:152`; `family/detail-sheets.tsx:242,253,280`; CSS `family.css:37`.
- styles: `fam-q`, 1 line.
- nearest: guided-form (`Hint`)
- verdict: use-kit (`Hint`).
- size: S.
- risk: none.

**sheet-save-lock**
- name: Sheet save that locks its form
- what: `useSheetSave` runs a save, keeps the refusal to show, then refreshes the page. Each sheet wraps its fields in `<fieldset disabled={pending} className="… m-0 min-w-0 border-0 p-0">` (Tailwind resets) so nothing changes while it saves, and refuses to close while pending.
- where: `family/saving.ts:52-69`; `family/custodian-sheet.tsx:69,121,134`; `family/detail-sheets.tsx:35,81,107,171,228`; `family/name-sheet.tsx:86,230-246`.
- styles: Tailwind `m-0 min-w-0 border-0 p-0` four times, `fam-form`.
- nearest: sheet (`InlineEditor` has Save and Cancel, but no lock)
- verdict: behaviour (`Sheet` gets `pending`, which locks its body and Close; a kit `useSave` hook).
- size: S.
- risk: the name sheet has its own busy rules (`NameBusy`, `student-card.tsx:330`).

### Form parts (`app/staff/_form-parts/`)

**form-part-wrappers**
- name: Thin wrappers around kit parts
- what: `ChoiceList`, `MenuChoiceList`, `DateField`, `DayPicker`, `Disclosure`, `FilterButton` and `TickBox` each pass straight to a kit part (`Select`, `DateField`, `Calendar`, `Disclosure`, `RoundButton`, `Checkbox`) under an old name. `MenuChoiceList` passes the Reports screen's `rp-grow` class into the kit Select. A comment calls the filter icon "set 2", though the icons are set 1.
- where: `_form-parts/choice-list.tsx:13-55`, `date-field.tsx:6-8`, `day-picker.tsx:5-20`, `disclosure.tsx:8-14`, `filter-button.tsx:6-19`, `tick-box.tsx:6-21`; used by `staff/reports/_dashboard/panel-filter.tsx`, `staff/reports/_dashboard/seats-year-filter.tsx`, `staff/roles/history.tsx`, `staff/roles/new-role-form.tsx`, `staff/roles/role-pane.tsx`.
- styles: none here; `rp-grow` in `staff/reports/reports.css:40`.
- nearest: form-parts, popover-list, filter-groups
- verdict: use-kit (the callers import the kit parts; delete the folder).
- size: S.
- risk: the callers are in other areas (Reports, Roles); DayPicker's `kind="date"` maps to `mode="day"`.

### Layout

**sub-page-layout**
- name: Sub-page opened in place on Home
- what: A column with the back pill on top, then `PageHeader`, then the content. Hand-made three times, with a matching hand-made loading skeleton (back pill, title, subtitle, card) that uses inline `style={{ display: "flex", … }}`.
- where: `check-in/new/page.tsx:36-165`, `check-in/[id]/page.tsx:62-104`, `family/page.tsx:71-126`; skeletons `check-in/new/loading.tsx:6-16`, `family/loading.tsx:6-18`; CSS `register.css:3`, `family.css:2`.
- styles: `rs-page`, `fam-page`, and inline styles.
- nearest: page-header, skeleton
- verdict: layout-part (`PageHeader` with `back`, and a matching skeleton).
- size: S.
- risk: none.

**two-column-page**
- name: Two-column page grid
- what: DESIGN.md names the two-column page `minmax(0, 1.25fr) minmax(280px, 0.9fr)`, falling to one column at 1000px. Family draws it by hand with 18px gaps, falling at 1100px. Home draws its own `1fr 300px` grids twice with a container query.
- where: `family.css:4,6`; `home.css:18,52-57,130-135`.
- styles: `fam-cols`, `hm-top`, `hm-body`.
- nearest: cards-chips (`Bento` covers equal cards only)
- verdict: layout-part (a kit `Columns` layout for the two named layouts).
- size: S.
- risk: the gaps differ from DESIGN.md's 24px; moving them changes Home and Family slightly.

## Files read

All `.tsx`, `.ts` and `.css` files in the area were read in full, except where noted.

- Shell: `app/staff/_new-shell/new-shell.tsx`, `new-shell.css`, `sidebar.tsx`, `sidebar-sections.tsx`, `sidebar-width.ts`, `top-bar-parts.tsx`, `top-bar-search.tsx`, `bare-shell.tsx`, `page-states.tsx`, `scroll-memory.ts`, `scroll-to-anchor.tsx`, `bell-actions.ts`, `bell-requests.ts`, `search-actions.ts`, `search-anchors.ts`, `search-areas.ts`; `search-view.ts` (imports and exported names only: it builds data, no UI).
- Staff root: `app/staff/layout.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, `forbidden.tsx`, `page.tsx`, `[...rest]/page.tsx`, `[...rest]/loading.tsx`.
- Home: `_home/home.css`, `chart.css`, `activity.css`, `stat-card.tsx`, `spark.ts`, `chart-card.tsx`, `find-family.tsx`, `register-button.tsx`, `activity-list.tsx`, `activity-log.tsx`, `notices.tsx`, `quick-actions.tsx`. The data files (`stats.ts`, `charts.ts`, `activity.ts`, `check-in-search.ts`, `seats-named.ts`, `quick-action-list.ts`, `activity-data.ts`, `seats-on-opening.ts`, `activity-actions.ts`, `check-in-search-actions.ts`) were checked for display helpers through their exported names only: they hold data, permissions and server actions, which the brief leaves out.
- Check-in: `check-in/page.tsx`, `loading.tsx`, `[id]/page.tsx`, `[id]/loading.tsx`, `new/page.tsx`, `new/loading.tsx`, `new/register.css`, `new/interview-sheet.tsx`, `new/draft.ts`. `new/register-students.tsx`: lines 1-260 and 960-1261 in full (the JSX, state and effects); lines 260-960 build the step list and save logic and were checked by grep for markup (no `className`, `style` or `<svg>` there). `new/questions.tsx`: lines 1-230, 340-660 and 760-1225 in full; lines 230-340 (Gender, Board and the start of School) and 660-760 (Custodian state) by grep (only kit parts and `rs-col`). `new/model.ts` (1057 lines, data) and `[id]/model.ts` checked by grep for formatters only. Not opened: `actions.ts`, `family.ts`, `outcome.ts`, `permissions.ts`, `route-to.ts`, `new/actions.ts`, `new/code-actions.ts`, `new/code-options.ts` (one formatter line seen by grep), `new/interview-actions.ts`, `new/permissions.ts`, `new/shapes.ts`, `[id]/actions.ts`: server actions, permissions and data shapes, no UI.
- Family: `family/page.tsx`, `family.css`, `loading.tsx`, `custodians-card.tsx`, `student-card.tsx`; `custodian-sheet.tsx`, `detail-sheets.tsx` and `name-sheet.tsx` by grep for every `className`, kit import, `Sheet`, `fieldset` and `toast`, plus their sheet heads and forms (lines 115-135 and 225-297 read); `saving.ts` lines 30-70. Not opened: `model.ts`, `reads.ts` (data).
- Form parts: all six files.
- Kit, for comparison: `components/kit/README.md`, `index.ts`, `list-tools.tsx` (`SearchField`), `list-tools.css` (`kit-search-x`), `search-results.tsx` (props), `search-results.css`, `stat-card.tsx`, `timeline.tsx`, `timeline.css`, `list-row.tsx`, `card.tsx` (props), `select.tsx` (size), `chips.tsx` (`Tag`), `button.tsx` (`TextLink`), `picked.css` (tabs), `kit.css` (`kit-num`, `kit-nums`), `dates.ts` (exports); `components/brand/logo-mark.tsx`; the indexes of guided-form, icons, illustrations and brand; `lib/design-site/catalog.ts` (ids and titles); `app/design/_kit/kit-page.tsx` (`StatCardCard`, `ShellCard`, `CARDS`); `DESIGN.md` Layout, Components, States and Typography.
- Tests checked for class selectors: `e2e/*.ts`, `tests/unit/*`.

## Cross-area notes

- **Money and count formatting** is copied across agents, applicants, apply, discount-code and the design demo (list under `display-formatters`). One kit formatter would serve every area.
- **Country flag lead** and the **previous school fields** are also in `app/staff/applicants/[id]/father-school.tsx`.
- **The kit demo draws its own pieces**: `app/design/_kit/place-parts.tsx` writes the flag span and the "Student's full name" preview, and `guided-demo.tsx:350` copies `again()`. When these become parts, the demo should use them.
- **The kit's own StatCard** draws its trend arrows as inline `<svg>` paths (`components/kit/stat-card.tsx:10-38`), outside the icon registry (DESIGN.md: "Never drawn in a page"; here it is drawn in a kit part).
- **The round logo** is placed with `next/image` by hand in `components/brand/brand-top-bar.tsx:63` and `components/kit/top-bar-home-or-back.tsx:52` as well as the shell.
- **Two-line names in Exo** (`fam-sh-name`, `rs-iv-tx b`) go against the Geist Work Rule; other record screens may do the same.
- **Hand-made search boxes**: any list toolbar or picker that needs a combobox will meet the same `SearchField` limits (no ref, no combobox props).
- **Stale-answer counters** (`latest-answer-wins`) likely repeat in Applicants, Interviews and Agents list screens.
- **`.kit-btn` overrides** for taller or wrapping buttons probably repeat elsewhere; grep `\.kit-btn` in screen CSS.
- **Back pill** (`ButtonLink` back with a Paper fill) may repeat on records opened from lists.
- **Raw kit classes in screens** (`className="kit-card"`, `kit-field`, `kit-search-x`) bypass the kit's components; grep `className="kit-` across `app/`.
- **`_form-parts` callers** are in Reports and Roles; those areas own the change.
- **Agents and design sites** use `NewShell` with their own top bars (`topBar`, `topBarEnd`); moving the shell touches both.

```json
[
  {"id":"shell-frame-stage","name":"Shell frame and stage","verdict":"new-part","nearest":"shell","size":"L","screens":["All staff pages","Agents site","Design site"],"files":["app/staff/_new-shell/new-shell.tsx","app/staff/_new-shell/new-shell.css","app/staff/layout.tsx","app/design/_kit/kit-page.tsx"]},
  {"id":"sidebar-nav","name":"Sidebar (head, groups, rows, folded rail, fallback)","verdict":"new-part","nearest":"shell","size":"M","screens":["Shell"],"files":["app/staff/_new-shell/sidebar.tsx","app/staff/_new-shell/new-shell.css","app/staff/_new-shell/new-shell.tsx"]},
  {"id":"sidebar-sections","name":"A page's sections under its sidebar row","verdict":"new-part","nearest":"shell","size":"M","screens":["Shell","Design site"],"files":["app/staff/_new-shell/sidebar-sections.tsx","app/staff/_new-shell/sidebar.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"sidebar-resize-remembered","name":"Sidebar resize handle and remembered sidebar","verdict":"behaviour","nearest":"none","size":"M","screens":["Shell"],"files":["app/staff/_new-shell/new-shell.tsx","app/staff/_new-shell/sidebar-width.ts","app/staff/shell-cookies.ts","app/staff/_new-shell/new-shell.css"]},
  {"id":"phone-drawer","name":"Phone drawer","verdict":"variant","nearest":"sheet","size":"S","screens":["Shell"],"files":["app/staff/_new-shell/new-shell.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"sidebar-toggle","name":"Sidebar toggle (quiet round button, pressed)","verdict":"variant","nearest":"buttons","size":"S","screens":["Shell"],"files":["app/staff/_new-shell/new-shell.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"count-pip","name":"Count pip on the bell","verdict":"new-part","nearest":"buttons","size":"S","screens":["Shell top bar"],"files":["app/staff/_new-shell/top-bar-parts.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"person-pill","name":"Signed-in person's pill","verdict":"new-part","nearest":"avatars","size":"S","screens":["Shell top bar"],"files":["app/staff/_new-shell/top-bar-parts.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"bell-popover-states","name":"Bell popover's loading and empty lines","verdict":"use-kit","nearest":"empty-state","size":"S","screens":["Shell top bar"],"files":["app/staff/_new-shell/top-bar-parts.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"popover-scroll-list","name":"Scrolling list inside a popover","verdict":"variant","nearest":"popover","size":"S","screens":["Shell top bar"],"files":["app/staff/_new-shell/top-bar-parts.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"top-bar-search-field","name":"Search field with combobox props and an end slot","verdict":"variant","nearest":"search-field","size":"M","screens":["Shell top bar","Home"],"files":["app/staff/_new-shell/top-bar-search.tsx","app/staff/_home/find-family.tsx","app/staff/_new-shell/new-shell.css","app/staff/_home/home.css"]},
  {"id":"search-combobox","name":"Live search combobox behaviour","verdict":"behaviour","nearest":"search-results","size":"M","screens":["Shell top bar","Home"],"files":["app/staff/_new-shell/top-bar-search.tsx","app/staff/_home/find-family.tsx"]},
  {"id":"key-shortcut","name":"Global key shortcut (Shift+S)","verdict":"behaviour","nearest":"key-hint","size":"S","screens":["Shell top bar"],"files":["app/staff/_new-shell/top-bar-search.tsx"]},
  {"id":"results-anchor","name":"Results panel anchored under its box","verdict":"behaviour","nearest":"search-results","size":"S","screens":["Shell top bar","Home"],"files":["app/staff/_new-shell/top-bar-search.tsx","app/staff/_home/find-family.tsx","app/staff/_home/home.css"]},
  {"id":"search-results-overrides","name":"Screens hiding parts of SearchResults on a phone","verdict":"kit-override","nearest":"search-results","size":"S","screens":["Shell top bar","Home"],"files":["app/staff/_new-shell/new-shell.css","app/staff/_home/home.css"]},
  {"id":"stage-scroll-memory","name":"Stage scroll kept per history entry, focus after a page change","verdict":"behaviour","nearest":"shell","size":"S","screens":["Shell"],"files":["app/staff/_new-shell/scroll-memory.ts","app/staff/_new-shell/new-shell.tsx"]},
  {"id":"scroll-to-anchor","name":"Scroll to the address's #anchor","verdict":"behaviour","nearest":"none","size":"S","screens":["Fee schedule","Seats","Staff and roles"],"files":["app/staff/_new-shell/scroll-to-anchor.tsx","app/staff/_new-shell/search-anchors.ts"]},
  {"id":"page-notice-error","name":"Page notice and page error states","verdict":"new-part","nearest":"empty-state","size":"S","screens":["Error","Not found","Forbidden"],"files":["app/staff/_new-shell/page-states.tsx","app/staff/error.tsx","app/staff/not-found.tsx","app/staff/forbidden.tsx","app/staff/[...rest]/page.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"brand-lockup","name":"Round logo and brand lockup","verdict":"new-part","nearest":"none","size":"S","screens":["Shell","Bare shell"],"files":["app/staff/_new-shell/sidebar.tsx","app/staff/_new-shell/bare-shell.tsx","app/staff/_new-shell/new-shell.css","components/brand/brand-top-bar.tsx","components/kit/top-bar-home-or-back.tsx"]},
  {"id":"page-rise","name":"Page-change rise","verdict":"behaviour","nearest":"shell","size":"S","screens":["All staff pages","Home"],"files":["app/staff/_new-shell/new-shell.css","app/staff/page.tsx"]},
  {"id":"use-hydrated","name":"Running-in-the-browser flag","verdict":"behaviour","nearest":"none","size":"S","screens":["Shell","Register students"],"files":["app/staff/_new-shell/new-shell.tsx","app/staff/check-in/new/register-students.tsx"]},
  {"id":"new-badge","name":"New badge","verdict":"variant","nearest":"chips","size":"S","screens":["Shell (design site sections)"],"files":["app/staff/_new-shell/sidebar-sections.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"date-eyebrow","name":"Date eyebrow line","verdict":"new-part","nearest":"type","size":"S","screens":["Home"],"files":["app/staff/page.tsx","app/staff/_home/home.css"]},
  {"id":"check-in-bar","name":"Check-in bar (search bar with a label and an action)","verdict":"new-part","nearest":"search-field","size":"M","screens":["Home"],"files":["app/staff/_home/find-family.tsx","app/staff/_home/home.css"]},
  {"id":"tall-button","name":"Tall 56px button that can wrap","verdict":"variant","nearest":"buttons","size":"S","screens":["Home","Register students","Check-in"],"files":["app/staff/_home/register-button.tsx","app/staff/_home/home.css","app/staff/check-in/new/register-students.tsx","app/staff/check-in/new/register.css","app/staff/_home/activity-list.tsx","app/staff/_home/activity.css"]},
  {"id":"folding-fab","name":"Register students that folds into a floating round button","verdict":"new-part","nearest":"buttons","size":"M","screens":["Home"],"files":["app/staff/_home/register-button.tsx","app/staff/_home/home.css"]},
  {"id":"stat-card-reveal-action","name":"Stat card action that shows on hover","verdict":"variant","nearest":"stat-card","size":"S","screens":["Home"],"files":["app/staff/_home/stat-card.tsx","app/staff/_home/home.css"]},
  {"id":"sparkline","name":"Sparkline (7-day line)","verdict":"new-part","nearest":"stat-card","size":"S","screens":["Home"],"files":["app/staff/_home/stat-card.tsx","app/staff/_home/spark.ts","app/staff/_home/home.css"]},
  {"id":"chart-tooltip","name":"Chart tooltip (number over words)","verdict":"variant","nearest":"tooltips","size":"M","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/stat-card.tsx","app/staff/_home/chart.css","app/staff/_home/home.css"]},
  {"id":"chart-grid-axis","name":"Chart grid and axis","verdict":"new-part","nearest":"none","size":"M","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/charts.ts","app/staff/_home/chart.css"]},
  {"id":"chart-columns","name":"Column chart (Classes)","verdict":"new-part","nearest":"none","size":"S","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/chart.css"]},
  {"id":"chart-line","name":"Line chart with glow (Months)","verdict":"new-part","nearest":"none","size":"M","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/charts.ts","app/staff/_home/chart.css"]},
  {"id":"chart-status-bars","name":"Horizontal bar list (Status)","verdict":"new-part","nearest":"none","size":"S","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/chart.css"]},
  {"id":"chart-seat-capsules","name":"Seat capsules and their key","verdict":"new-part","nearest":"none","size":"M","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/chart.css"]},
  {"id":"chart-ring","name":"Donut ring with its legend (Sources)","verdict":"new-part","nearest":"none","size":"M","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/charts.ts","app/staff/_home/chart.css"]},
  {"id":"chart-card-overrides","name":"Chart card's changes to Card and TabSwitch","verdict":"kit-override","nearest":"tabs","size":"S","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/chart.css"]},
  {"id":"year-pick","name":"Admission year picker on the chart card","verdict":"use-kit","nearest":"year-chip","size":"S","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/chart.css"]},
  {"id":"chart-empty-line","name":"No applicants for the year line","verdict":"variant","nearest":"empty-state","size":"S","screens":["Home"],"files":["app/staff/_home/chart-card.tsx","app/staff/_home/chart.css"]},
  {"id":"quick-action-tile","name":"Quick action tile","verdict":"variant","nearest":"list-row","size":"S","screens":["Home"],"files":["app/staff/_home/quick-actions.tsx","app/staff/page.tsx","app/staff/_home/home.css"]},
  {"id":"note-title-list-actions","name":"Note with a title, a list and actions","verdict":"variant","nearest":"note","size":"S","screens":["Home","Family"],"files":["app/staff/_home/notices.tsx","app/staff/_home/home.css","app/staff/family/custodian-sheet.tsx","app/staff/family/family.css"]},
  {"id":"activity-log-list","name":"Activity log list (a timeline in columns)","verdict":"new-part","nearest":"timeline","size":"M","screens":["Home"],"files":["app/staff/_home/activity-list.tsx","app/staff/_home/activity-log.tsx","app/staff/_home/activity.css"]},
  {"id":"activity-card-overrides","name":"Activity log's changes to Card and Pagination","verdict":"kit-override","nearest":"cards-chips","size":"S","screens":["Home"],"files":["app/staff/_home/activity.css","app/staff/_home/activity-list.tsx"]},
  {"id":"date-helpers-duplicate","name":"Date helpers written again","verdict":"use-kit","nearest":"form-parts","size":"S","screens":["Home"],"files":["app/staff/_home/stats.ts","app/staff/_home/stat-card.tsx","components/kit/dates.ts"]},
  {"id":"display-formatters","name":"Display formatting helpers (money, counts, lists, names, dates)","verdict":"behaviour","nearest":"none","size":"M","screens":["Home","Register students","Check-in","Family","Shell","Agents","Applicants","Apply","Discount code"],"files":["app/staff/check-in/new/model.ts","app/staff/check-in/new/questions.tsx","app/staff/_home/stats.ts","app/staff/_home/activity.ts","app/staff/_home/check-in-search.ts","app/staff/family/page.tsx","app/staff/family/student-card.tsx","app/staff/_new-shell/top-bar-parts.tsx","app/staff/agents/discount-outcome.ts","app/staff/agents/fee-impact.tsx","app/staff/applicants/[id]/interview-outcome.ts","app/staff/applicants/[id]/referral-outcome.ts","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/sibling-actions.ts","app/staff/fees/format.ts","app/apply/questions.tsx","app/discount-code/copy.ts"]},
  {"id":"latest-answer-wins","name":"Latest answer wins (debounced lookups, stale answers dropped)","verdict":"behaviour","nearest":"none","size":"S","screens":["Home","Register students","Check-in","Shell top bar"],"files":["app/staff/_home/activity-list.tsx","app/staff/check-in/new/questions.tsx","app/staff/check-in/new/interview-sheet.tsx","app/staff/_new-shell/top-bar-search.tsx","app/staff/_home/find-family.tsx"]},
  {"id":"back-pill","name":"Back pill above a sub-page","verdict":"variant","nearest":"buttons","size":"S","screens":["Register students","Check-in","Family"],"files":["app/staff/check-in/new/page.tsx","app/staff/check-in/[id]/page.tsx","app/staff/family/page.tsx","app/staff/check-in/new/register.css","app/staff/family/family.css"]},
  {"id":"year-band","name":"Joining in year band with Change Year","verdict":"variant","nearest":"note","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx","app/staff/check-in/new/register.css"]},
  {"id":"live-preview-line","name":"Live preview line (Student's full name)","verdict":"variant","nearest":"names-codes","size":"S","screens":["Register students","Check-in","Family"],"files":["app/staff/check-in/new/questions.tsx","app/staff/family/name-sheet.tsx","app/staff/check-in/new/register.css","app/staff/family/family.css","app/design/_kit/place-parts.tsx"]},
  {"id":"compare-pair","name":"Two values side by side","verdict":"new-part","nearest":"sections-kv","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx","app/staff/check-in/new/register.css"]},
  {"id":"text-link-target","name":"Text link with a full tap target","verdict":"variant","nearest":"buttons","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx","app/staff/check-in/new/register.css"]},
  {"id":"table-two-line-cell","name":"Table cell with a title over a caption, and a smaller table","verdict":"variant","nearest":"table","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx","app/staff/check-in/new/register.css"]},
  {"id":"interview-row","name":"Row in the Register for interview sheet","verdict":"use-kit","nearest":"list-row","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/interview-sheet.tsx","app/staff/check-in/new/register.css"]},
  {"id":"tag-with-icon","name":"Tag with an icon (Registered for interview)","verdict":"variant","nearest":"chips","size":"S","screens":["Register students","Check-in","Family"],"files":["app/staff/check-in/new/interview-sheet.tsx","app/staff/check-in/new/register-students.tsx","app/staff/family/student-card.tsx","app/staff/check-in/new/register.css","app/staff/family/family.css"]},
  {"id":"form-draft","name":"Form draft kept in the tab","verdict":"behaviour","nearest":"none","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/draft.ts","app/staff/check-in/new/register-students.tsx"]},
  {"id":"choice-answer-on-pick","name":"A choice that answers on a tap, and again after Change","verdict":"behaviour","nearest":"selectors","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx","app/design/_kit/guided-demo.tsx"]},
  {"id":"focus-after-reveal","name":"Focus a field once its reveal has opened","verdict":"behaviour","nearest":"guided-form","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx"]},
  {"id":"flag-lead","name":"Country flag in the type-ahead field","verdict":"variant","nearest":"type-ahead","size":"S","screens":["Register students","Check-in","Family","Applicants"],"files":["app/staff/check-in/new/questions.tsx","app/staff/family/detail-sheets.tsx","app/staff/applicants/[id]/father-school.tsx","app/design/_kit/place-parts.tsx"]},
  {"id":"previous-school-fields","name":"Previous school fields","verdict":"new-part","nearest":"type-ahead","size":"M","screens":["Register students","Check-in","Family","Applicants"],"files":["app/staff/check-in/new/questions.tsx","app/staff/family/detail-sheets.tsx","app/staff/applicants/[id]/father-school.tsx"]},
  {"id":"note-field-textarea","name":"Long note typed in a one-line field","verdict":"use-kit","nearest":"form-parts","size":"S","screens":["Register students","Check-in"],"files":["app/staff/check-in/new/questions.tsx"]},
  {"id":"record-card-head","name":"Student card head (avatar, name, number, chips)","verdict":"new-part","nearest":"cards-chips","size":"S","screens":["Family"],"files":["app/staff/family/student-card.tsx","app/staff/family/family.css"]},
  {"id":"contact-block","name":"Contact block (custodian with numbers)","verdict":"new-part","nearest":"list-row","size":"S","screens":["Family"],"files":["app/staff/family/custodians-card.tsx","app/staff/family/family.css"]},
  {"id":"total-band","name":"Total band","verdict":"new-part","nearest":"table","size":"S","screens":["Family"],"files":["app/staff/family/page.tsx","app/staff/family/family.css"]},
  {"id":"kv-empty-value","name":"Not recorded yet value in a key-value list","verdict":"variant","nearest":"sections-kv","size":"S","screens":["Family"],"files":["app/staff/family/student-card.tsx","app/staff/family/family.css"]},
  {"id":"sheet-quiet-label","name":"Quiet label for a question in a sheet","verdict":"use-kit","nearest":"guided-form","size":"S","screens":["Family"],"files":["app/staff/family/custodian-sheet.tsx","app/staff/family/detail-sheets.tsx","app/staff/family/family.css"]},
  {"id":"sheet-save-lock","name":"Sheet save that locks its form","verdict":"behaviour","nearest":"sheet","size":"S","screens":["Family"],"files":["app/staff/family/saving.ts","app/staff/family/custodian-sheet.tsx","app/staff/family/detail-sheets.tsx","app/staff/family/name-sheet.tsx"]},
  {"id":"form-part-wrappers","name":"Thin wrappers around kit parts","verdict":"use-kit","nearest":"form-parts","size":"S","screens":["Reports","Roles"],"files":["app/staff/_form-parts/choice-list.tsx","app/staff/_form-parts/date-field.tsx","app/staff/_form-parts/day-picker.tsx","app/staff/_form-parts/disclosure.tsx","app/staff/_form-parts/filter-button.tsx","app/staff/_form-parts/tick-box.tsx","app/staff/reports/_dashboard/panel-filter.tsx","app/staff/reports/_dashboard/seats-year-filter.tsx","app/staff/roles/history.tsx","app/staff/roles/new-role-form.tsx","app/staff/roles/role-pane.tsx","app/staff/reports/reports.css"]},
  {"id":"sub-page-layout","name":"Sub-page opened in place on Home","verdict":"layout-part","nearest":"page-header","size":"S","screens":["Register students","Check-in","Family"],"files":["app/staff/check-in/new/page.tsx","app/staff/check-in/[id]/page.tsx","app/staff/family/page.tsx","app/staff/check-in/new/loading.tsx","app/staff/family/loading.tsx","app/staff/check-in/new/register.css","app/staff/family/family.css"]},
  {"id":"two-column-page","name":"Two-column page grid","verdict":"layout-part","nearest":"cards-chips","size":"S","screens":["Family","Home"],"files":["app/staff/family/family.css","app/staff/_home/home.css"]}
]
```
