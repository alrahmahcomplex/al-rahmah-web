# Area 4: agents' app, Discount code pages, sign-in, Admission form, landing page, shared pieces

84 findings. new-part 12 · variant 19 · use-kit 16 · kit-override 5 · old-part 5 · behaviour 13 · layout-part 1 · not-catalogued 13.
The agents' app is mostly kit, held together by about 150 lines of `ag-` CSS. That CSS draws parts the kit lacks (stat tiles, result panel, code display, link box) and changes kit parts (wide ghost size, a filled red button, page header, list card).
The public pages (Discount code, sign-in, Admission form, landing, 404/500) still lean on lucide, `ui/button`, sonner and Tailwind copies. The same five blocks are redrawn on 5 to 8 screens: the result panel, the big title, the call-the-office line, the outlined pill and the code/link boxes. None of the brand parts has a catalogue entry (3 findings), and 10 groups of guided-form files or exports have none either.

Conventions: paths are from the repo root `al-rahmah-web/`. "Nearest" is a catalogue id from `lib/design-site/catalog.ts`. Line numbers are from `main` at c775e152.

## Findings

### Agents' app (`app/(agents)/`)

**agents-bell**
- name: Agents' bell with news pip
- what: A 40px RoundButton `bell` opening a kit Popover of ListRows (recent student changes), with the orange count pip; opening marks everything seen. Empty state is a bare `ns-pop-line` sentence. A copy of the staff `Bell`, made because the staff one hard-codes its words and loads its own requests.
- where: `app/(agents)/agents-shell.tsx:68-126` (used :311); staff original `app/staff/_new-shell/top-bar-parts.tsx:24-91`
- styles: staff shell classes `ns-bellw`, `ns-pip`, `ns-requests`, `ns-pop-line` (`app/staff/_new-shell/new-shell.css:184-207`, ~25 lines)
- nearest: shell
- verdict: variant: the shell's Bell takes `items`, `title`, `emptyText`, `unread`, `onOpen` props so both apps use one Bell; the empty line should be a kit EmptyState `inbox` or a kit sentence style.
- size: M. Two data sources (server action vs. props) to fold behind one prop shape.
- risk: unit tests on the agents bell count (bell-state); staff Bell loads on open via server action.

**account-menu**
- name: Account menu popover (agents' Menu)
- what: The 40px Menu RoundButton opens a `role="menu"` popup built on base-ui Popover directly (not the kit Popover): the MenuProfileRow, a Mist rule, a quiet "Language" label, the LanguageSwitch, another rule, then a red Sign out item. Focus is trapped and there is a hidden Close. It closes when the language changes.
- where: `app/(agents)/agents-shell.tsx:144-212`
- styles: `app/(agents)/agents.css:133-136` (`ag-menu-pop`, `ag-hr`, `ag-menu-label`, `ag-lsw`), plus `kit-pop`, `kit-pop-pos` reused by hand; ~8 lines
- nearest: profile-row (and the uncatalogued BrandMenu, which is the same idea on public pages)
- verdict: new-part: an "Account menu" (popover with profile row, labelled sections, rules and menu items), or a `menu` mode on the kit Popover.
- size: M. It needs menu semantics and a section/rule API.
- risk: e2e tests select `role=menu` and the sign-out item; `kit-pop` classes are used outside the kit.

**menu-item-danger**
- name: Red menu item (Sign out, Futa fomu yote)
- what: A 44px full-width row in a menu with an 18px icon and a red Geist 600 15px label; Red Tint on hover; inset focus ring.
- where: `app/(agents)/agents-shell.tsx:194-205`; same look hand-drawn in `components/brand/brand-menu.tsx:182` (Tailwind `text-[#c81e1e]`)
- styles: `app/(agents)/agents.css:137-143` (~7 lines); Tailwind in brand-menu
- nearest: profile-row, filter-menu (its `kit-filter-opt` rows)
- verdict: new-part: a menu item (default and `bad` tone) for the account menu and the brand menu.
- size: S. One row style.
- risk: none known.

**agents-top-search**
- name: Agents' top bar search (plain GET form)
- what: A kit `Field size="search"` inside the staff shell's `ns-search` form; it submits `q` to /students and keeps the typed words in step with the address. It has no results popover, key hint or Clear. On phones it trims the right padding.
- where: `app/(agents)/agents-shell.tsx:37-66` (used :305-309)
- styles: `ns-search` from staff shell; override `app/(agents)/agents.css:6-8` (`[data-agents-shell] .ns-search .kit-field[data-size="search"] { padding-right: 12px }`)
- nearest: shell (TopBarSearch), compact-fields
- verdict: variant: the shell's top-bar search needs a `mode="form"` (submit to a list page) so the agents app does not rebuild it and override the field's padding.
- size: S. Wrapper and prop.
- risk: the address keeps `q`; the Students page reads it.

**filled-red-button**
- name: Filled red Sign out button
- what: The kit `Button variant="bad"` repainted solid Alert Red with white text, hover darker red. DESIGN.md says "No button is ever filled red".
- where: `app/(agents)/agents-shell.tsx:131` (class `ag-bad-fill`)
- styles: `app/(agents)/agents.css:146-147` (2 lines)
- nearest: buttons
- verdict: kit-override: it changes Button `bad` from outlined to filled. Drop the override (use `bad` as it is) or get the owner to approve a filled variant.
- size: S. A one-line removal.
- risk: the owner may have approved the filled look in the agents prototype v5; check before removing.

**sheet-confirm-no-body**
- name: Confirmation sheet with no body
- what: A kit Sheet that has only a title, a hint and a foot (Sign out / Stay). The body gets an empty `<div>` hidden by `:empty`, because Sheet needs children.
- where: `app/(agents)/agents-shell.tsx:244-263` (:262)
- styles: `app/(agents)/agents.css:148`
- nearest: sheet
- verdict: variant: Sheet should accept no children (a confirm sheet), drawing no empty body.
- size: S
- risk: Sheet focus management moves focus to the title; check with no body.

**stat-tiles**
- name: Linked stat tiles ("Where your families are")
- what: Four small linked tiles in a 4-up grid (2-up up to 860px): a 13px label over an Exo 800 italic 32px number. They sit on Lavender Chrome; hover is Whisper, a stronger line and a 1px rise. `data-tone` turns the number green (Enrolled) or red (Declined). No rise under reduced motion.
- where: `app/(agents)/home/page.tsx:205-222`
- styles: `app/(agents)/agents.css:19-38` (`ag-stats`, `ag-stat`; ~20 lines)
- nearest: stat-card
- verdict: variant: StatCard needs a `compact` linked tile (label, number, tone; no graph).
- size: M. A new size plus tones and link behaviour.
- risk: e2e may select `.ag-stat` links.

**card-head-action**
- name: Card title with an action at its right
- what: A Card whose h2 title shares a row with the year chip. Card has no slot for this, so the screen writes its own head and its own `kit-card-title` h2.
- where: `app/(agents)/home/page.tsx:184-199`
- styles: `app/(agents)/agents.css:41` (`ag-card-head`), `:42` (`ag-stat-note`)
- nearest: cards-chips, year-chip
- verdict: variant: Card gets an `action` prop drawn at the title's right (the year-chip part already says "a choice at a card's top right").
- size: S
- risk: none.

**external-button-link**
- name: Button-looking external link (WhatsApp)
- what: Raw `<a className="kit-btn kit-go|kit-ghost kit-wide">` for `wa.me` links that open in a new tab, because `ButtonLink` wraps `next/link` only. The home one is resized to 56px/17px.
- where: `app/(agents)/home/page.tsx:171-175`; `app/(agents)/home/share-actions.tsx:54-57, 116-119`; `app/(agents)/students/[id]/reminder-actions.tsx:131-134`; `app/auth/moved-notice.tsx:46-48`; `app/auth/reset-password/reset-password-form.tsx:72`; `app/auth/login-form.tsx:113-115`
- styles: kit classes, plus `app/(agents)/agents.css:16` (`ag-wa`: min-height 56px, 17px)
- nearest: buttons
- verdict: variant: ButtonLink takes an external `href` (renders `<a>`, `target`, `rel`); the 56px size goes away or becomes an approved size.
- size: S
- risk: none.

**wide-ghost-pill**
- name: Wide outlined pill (52px, full round)
- what: The kit's wide ghost is 64px with 24px corners ("a wide ghost that adds something"). Screens squeeze it to a 52px full pill at 15–16px for plain second actions (Copy message, Copy link, No code? Get one, Share). The Discount code pages draw the same pill by hand.
- where: override `app/(agents)/agents.css:63-64` (used `app/(agents)/home/share-actions.tsx:54-63`, `app/(agents)/students/[id]/reminder-actions.tsx:135`); `app/auth/login-form.tsx:115, 150` (`!min-h-[52px] !rounded-full !text-[15px]`); hand-made `app/discount-code/registration-form.tsx:878-879` (`OUTLINED_PILL`, used :938, :944); `app/discount-code/students/dashboard.tsx` (dead)
- styles: agents.css 2 lines; Tailwind `!` overrides; OUTLINED_PILL Tailwind string
- nearest: buttons
- verdict: variant: Button `size="wide"` `variant="ghost"` needs a second look (52px pill) for plain alternatives, apart from the 64px "adds" ghost.
- size: S
- risk: the owner set the 64px rule; an approval is needed for the second look.

**message-text-box**
- name: Read-only message box
- what: A Lavender Whisper box (18px corners, 14.5px/1.5) showing a ready WhatsApp/SMS message, `aria-live` when the chosen message changes; copy and share buttons sit under it.
- where: `app/(agents)/home/share-actions.tsx:51-53`; `app/(agents)/students/[id]/page.tsx:94`; dead copies `app/discount-code/students/dashboard.tsx:73, 211`
- styles: `app/(agents)/agents.css:59-62` (`ag-msg`, 4 lines)
- nearest: message-box
- verdict: variant: MessageBox `readOnly` (no text area, no inner copy button) or use MessageBox as it is (editable) as the Promo code share does.
- size: S
- risk: unit test `agent-dashboard.test` targets the dead copy only.

**status-word**
- name: Coloured status word in a row caption
- what: The student's status as coloured 600 text inside the ListRow caption: indigo, green for Enrolled, red for Declined.
- where: `app/(agents)/students/page.tsx:143-148`
- styles: `app/(agents)/agents.css:74-76` (`ag-stt`)
- nearest: chips (StatusChip)
- verdict: variant: StatusChip needs a `plain` (text-only) form, or the row uses StatusChip as its `trailing`.
- size: S
- risk: lifecycle colours "mean only lifecycle"; Visited/Applied would differ from StatusChip's tints.

**row-title-meta**
- name: Quiet suffix after a row title
- what: "· Form 1" or a year after the name, in regular Slate Quiet inside a row title or summary value.
- where: `app/(agents)/home/page.tsx:236`; `app/(agents)/reminders/page.tsx:226`; `app/(agents)/students/page.tsx:153`; `app/apply/questions.tsx:246, 286, 303`; `app/discount-code/students/dashboard.tsx:185` (dead)
- styles: `app/(agents)/agents.css:43, 53` (`ag-yr`, `ag-row-cls`); Tailwind `font-normal text-slate-500`
- nearest: list-row, summary-rows
- verdict: variant: ListRow and SummaryRow take a `meta` beside the title/value.
- size: S
- risk: none.

**list-card-override**
- name: List of rows in a card (padding and first line changed)
- what: A Card holding ListRows with its block padding cut to 8px and the first row's top line removed.
- where: `app/(agents)/reminders/page.tsx:218`; `app/(agents)/students/page.tsx:131`
- styles: `app/(agents)/agents.css:72-73` (`.ag-list-card > .kit-row:first-child { border-top: 0 }`)
- nearest: list-row, cards-chips
- verdict: kit-override: it changes Card padding and the ListRow line. ListRow already draws "none above the first", so check why; add a Card `list` padding if the owner wants it.
- size: S
- risk: none.

**page-header-override**
- name: Page header kept on one line on a phone
- what: The screen forces PageHeader's actions to the right and stops wrapping under 520px; it also nudges a chip inside the actions.
- where: `app/(agents)/home/page.tsx:156`; `app/(agents)/students/page.tsx:107, 119`
- styles: `app/(agents)/agents.css:5, 9-14, 46` (`.ag-ph .kit-ph-act`, `.kit-chip` margin)
- nearest: page-header
- verdict: kit-override: it changes PageHeader's phone layout. Make it a PageHeader prop (`actionsStay`) or the default.
- size: S
- risk: staff screens share PageHeader.

**load-more**
- name: "Show more" button under a list
- what: Raw `kit-btn kit-ghost` on a `next/link` that adds 25 rows; at the cap a quiet line says to search.
- where: `app/(agents)/students/page.tsx:170-179`
- styles: `app/(agents)/agents.css:77` (`ag-more`)
- nearest: pagination, list-foot
- verdict: use-kit: Pagination/ListFoot (README: "Pagination, not Load more"), or at least ButtonLink ghost small.
- size: S
- risk: the owner chose "See all" plus "more" on a phone (28 Nov); needs a prototype round to switch.

**no-match-line**
- name: "Nothing matches" line in a list card
- what: A plain 14.5px Slate Soft sentence where the rows would be.
- where: `app/(agents)/students/page.tsx:133`
- styles: `app/(agents)/agents.css:78` (`ag-empty-line`)
- nearest: empty-state
- verdict: use-kit: EmptyState `search`.
- size: S
- risk: none.

**filter-summary-line**
- name: Results/filter summary line with "Show all"
- what: Under the page title: "Results for "…" · 12 · all years" plus a text link back, or "Enrolled · 4". DESIGN.md describes the same thing for the list toolbar ("Filtered by …", with Clear filters), but no kit part draws it.
- where: `app/(agents)/students/page.tsx:87-102`
- styles: `app/(agents)/agents.css:68-71` (`ag-sub`)
- nearest: list-toolbar
- verdict: new-part: a filter summary line (words plus a reset link), shared with staff lists.
- size: S
- risk: none.

**declined-step**
- name: Declined state in place of the step track
- what: A red Exo 800 italic 22px "Declined" and a reason line, shown instead of the StepTrack. Then a quiet "not active" line and a KV list behind a Mist rule.
- where: `app/(agents)/students/[id]/page.tsx:69-81`
- styles: `app/(agents)/agents.css:81-87` (`ag-step-wrap`, `ag-declined-title`, `ag-declined-why`, `ag-not-active`, `ag-kv-sep`; ~7 lines)
- nearest: step-track
- verdict: variant: StepTrack gets an `ended` / declined state with its reason.
- size: S
- risk: none.

**kv-separator-and-note**
- name: Rule above a key-value list; quiet one-line note
- what: A Mist top line and 14px padding around a KeyValueList; a quiet "not active" sentence.
- where: `app/(agents)/students/[id]/page.tsx:79-89`
- styles: `app/(agents)/agents.css:86-87`
- nearest: sections-kv, note
- verdict: use-kit: Section (its line and padding) and Note for the one sentence.
- size: S
- risk: none.

**mono-code-value**
- name: Monospace code value in the profile sheet
- what: The agent's code in 600 15px monospace indigo inside a KeyValueList value.
- where: `app/(agents)/agents-shell.tsx:232`
- styles: `app/(agents)/agents.css:88` (`ag-mono`)
- nearest: code-chip
- verdict: use-kit: CodeChip (it shows a code with copy) or a kit `numeric`/code value in KeyValueList.
- size: S
- risk: none.

**bell-seen-memory**
- name: Remembered "last opened" for the bell
- what: The time the bell was last opened, kept in `localStorage` behind try/catch, read through `useSyncExternalStore` with a server snapshot so the pip does not flash.
- where: `app/(agents)/bell-state.ts:5-71`; used `app/(agents)/agents-shell.tsx:72-79`
- styles: none
- nearest: none
- verdict: behaviour: a kit hook (`useStoredValue` / `useSeenSince`) beside the shared Bell.
- size: S
- risk: unit tests on bell-state.

### Shared across the agents' app, Discount code, sign-in and Admission form

**finished-state-variants**
- name: Result panel (finished, waiting, switched off)
- what: A centred column of a mark (FinishMark with confetti, or a 64px icon disc), a 26px Exo title, a hint, notes, the next action and the call line. The kit FinishedState covers only part of it: it always draws its own FinishMark (no ref, so no `rainConfetti`), has no icon-disc option, and its title is always an h2.
- where: `app/(agents)/home/page.tsx:32-61` (OffCard, UnavailableCard); `app/(agents)/home/share-actions.tsx:73-130` (WaitingCodeView), `:144-172` (WelcomeFinishView, inline `style={{width:"100%"}}` :166); `app/discount-code/registration-form.tsx:889-985` (Confirmation); `app/auth/moved-notice.tsx:21-75`; `app/auth/reset-password/reset-password-form.tsx:62-80`; `app/apply/confirmation.tsx:46-111`; dead `app/discount-code/account-off.tsx:20-57`, `app/discount-code/students/waiting.tsx:53-97`
- styles: `app/(agents)/agents.css:91-98` (`ag-narrow`, `ag-done`, `ag-done-title`, `ag-done-hint`); Tailwind elsewhere
- nearest: task-finished, finish
- verdict: variant: FinishedState gets `mark="finish" | IconName` (icon in a StepIcon disc), forwards the mark's ref (or a `confetti` prop), and takes a heading level and a `headingRef`.
- size: M. Eight screens, three tones of state.
- risk: tests read headings and `data-own-code`; title focus on finish is relied on by e2e.

**icon-disc**
- name: Icon in a Lavender Whisper disc
- what: A 56–64px Whisper circle holding a 24–28px indigo icon, above a result title.
- where: `app/(agents)/home/page.tsx:38-40`; `app/auth/moved-notice.tsx:22`; dead `app/discount-code/account-off.tsx:26-31` (inline `--icon-line` style and hex)
- styles: `app/(agents)/agents.css:99-102` (`ag-disc`); Tailwind `size-14 … bg-[var(--gf-whisper)]`
- nearest: sign-up-steps (StepIcon)
- verdict: use-kit: StepIcon (64px Whisper disc, 28px icon).
- size: S
- risk: none.

**screen-title**
- name: Big task title (Exo 800 italic 26px indigo)
- what: The title of a public step or result: Exo 800 italic 26px/1.18, Rahmah Indigo, balanced, often focusable (tabIndex −1) so it is read out when a step changes. Sign-in has a 24px version (`AuthHeading`) with a 13px intro.
- where: `app/(agents)/home/page.tsx:41`, `app/(agents)/home/share-actions.tsx:110, 164`; `app/discount-code/self-confirm-flow.tsx:58` (`TITLE`, used :294, :309, :463, :609); `app/discount-code/registration-form.tsx:920-925`; `app/discount-code/link-request-form.tsx:150-158`; `app/discount-code/set-password/set-password-form.tsx:46` (`HEADING`); `app/apply/confirmation.tsx:55`; `components/auth-card.tsx:67-74` (AuthHeading, used in `app/auth/moved-notice.tsx:26`, `app/auth/forgot-password-flow.tsx:93, 103, 227, 296, 347`, `app/auth/reset-password/reset-password-form.tsx:64, 89`); `app/auth/login-form.tsx:79`; `app/auth/confirm/confirm-form.tsx:57`; `app/by-language/[state]/page.tsx:91`, `app/not-found.tsx:22`, `app/error.tsx:21` (clamp 26–32px)
- styles: `app/(agents)/agents.css:94-97`; Tailwind strings in every other file
- nearest: task-finished (`kit-done-title`), guided-form (QuestionTitle)
- verdict: new-part: a "Task title" (level, focusable, optional intro line) used by results, steps and sign-in.
- size: S
- risk: e2e finds headings by role and name, not class; low.

**code-display**
- name: Big dashed code box
- what: A person's own Discount code (or the agents' web address) shown large: Exo 800 italic 38–40px indigo in a dashed Line Strong outline, 16–18px corners; 32px under 330px.
- where: `app/(agents)/home/share-actions.tsx:111`; `app/discount-code/registration-form.tsx:926-931` (`data-own-code`); `app/auth/moved-notice.tsx:42` (15px version for an address); dead `app/discount-code/students/waiting.tsx:58`
- styles: `app/(agents)/agents.css:103-108` (`ag-wt-code`); Tailwind elsewhere
- nearest: code-chip
- verdict: new-part: "Code display" (large and small sizes).
- size: S
- risk: tests read `data-own-code`.

**link-box**
- name: Referral link box
- what: A label ("Your link") over the link in 13.5px monospace on Whisper, wrapping anywhere and selectable, with a wide Copy link button under it.
- where: `app/(agents)/agents-shell.tsx:237-238`; `app/(agents)/home/share-actions.tsx:114-115`; `app/discount-code/registration-form.tsx:934-937`; dead `app/discount-code/students/waiting.tsx:64-65`, `app/discount-code/students/dashboard.tsx:109`
- styles: `app/(agents)/agents.css:109-115, 144` (`ag-wt-col`, `ag-wt-lab`, `ag-link-box`, `ag-profile-link-label`); Tailwind `bg-[#f8f7fd] … font-mono`
- nearest: code-block
- verdict: variant: CodeBlock (it has `label`, monospace and copy) with an option to drop its corner copy button when a wide Copy button follows, and to wrap instead of scrolling sideways.
- size: S
- risk: none.

**call-office**
- name: Call-the-office line
- what: A quiet sentence, then the office number as a 44px Exo italic call link with the phone icon and a Whisper hover. The kit already has it as `CallOffice` (guided-form, shown on the sign-up-steps card), but it is drawn by hand eight more times. Some copies use lucide `Phone`, `blue-600` or a different size (13–14px underlined in link-request).
- where: hand copies `app/(agents)/home/share-actions.tsx:174-185` (OfficeCallLine; used `app/(agents)/home/page.tsx:43, 56`, share-actions :127, :169); `app/discount-code/registration-form.tsx:973-982`; `app/discount-code/link-request-form.tsx:124-138` (another `CallOffice`, used `app/auth/forgot-password-card.tsx:31`); `app/apply/confirmation.tsx:98-107`; `app/auth/moved-notice.tsx:66-72`; `app/by-language/[state]/page.tsx:111-118`; dead `app/discount-code/account-off.tsx:46-55`, `app/discount-code/students/waiting.tsx:87-95`. Kit `components/guided-form/controls.tsx:402-415`
- styles: `app/(agents)/agents.css:118-130` (`ag-help`, `ag-tel`, `ag-call`, `ag-call-link`); Tailwind copies
- nearest: sign-up-steps (CallOffice)
- verdict: use-kit: CallOffice. Its own Tailwind (`text-blue-600`, `hover:bg-blue-50`) should move to tokens at the same time. The agents' Home help sentence with an inline number (`ag-help`/`ag-tel`, `app/(agents)/home/page.tsx:257-262`) can be CallOffice or a TextLink.
- size: S
- risk: the link-request `CallOffice` name clashes with the kit one; tests import `CallOffice` from `app/discount-code/link-request-form`.

**text-links**
- name: Hand-made text links
- what: Indigo underlined links and link-buttons, at 12–15px, in many hand-drawn forms. The kit `TextLink` is a `<button>` only, so screens put `kit-link` on `next/link` or write Tailwind. Also the quiet "Staff sign-in" / "Forgot password?" foot links (slate, underline on hover).
- where: `kit-link` on Link: `app/(agents)/home/page.tsx:245`, `app/(agents)/students/page.tsx:92, 165, 191`; Tailwind: `app/discount-code/registration-form.tsx:823, 846-851`, `app/discount-code/set-password/set-password-form.tsx:77-80`, `app/discount-code/link-request-form.tsx:115-121` (SignInLink), `app/discount-code/account-message.tsx:16-25`, `app/discount-code/self-confirm-flow.tsx:301, 487, 495, 515`, `app/auth/forgot-password-flow.tsx:255-263, 283`, `app/auth/login-form.tsx:137-139, 167`, `app/auth/reset-password/reset-password-form.tsx:126`, `app/auth/confirm/confirm-form.tsx:124`, `app/auth/moved-notice.tsx:58-60`, `app/by-language/[state]/page.tsx:125-130`, `app/not-found.tsx:42-47`, `app/error.tsx:41-46`
- styles: Tailwind (`text-blue-600 underline underline-offset-2`, `text-slate-500 hover:underline`)
- nearest: buttons (TextLink)
- verdict: variant: TextLink takes `href` (renders a Link/`<a>`) and a `quiet` small look for foot links.
- size: S
- risk: e2e finds links by name; none by class.

**copy-to-clipboard**
- name: Copy with confirmation
- what: `navigator.clipboard.writeText`, then a toast (agents) or an inline "Copied" swap for 1.6s with an `aria-live` failure line (Discount code, Admission form). The kit has this inside CodeChip, CodeBlock and MessageBox but does not export it.
- where: `app/(agents)/agents-shell.tsx:158-166`; `app/(agents)/home/share-actions.tsx:34-41, 97-105`; `app/(agents)/students/[id]/reminder-actions.tsx:120-127`; `app/discount-code/registration-form.tsx:900-907, 938-951`; `app/apply/confirmation.tsx:114-138` (CopyButton); dead `app/discount-code/students/dashboard.tsx`, `waiting.tsx`
- styles: none (behaviour)
- nearest: code-chip, code-block, message-box
- verdict: behaviour: a kit `useCopy(value, words)` hook and one Copy button, used by the three kit parts and the screens.
- size: S
- risk: one confirms by toast, the other inline; pick one with the owner.

**whatsapp-link-helper**
- name: WhatsApp share link builder
- what: Builds `https://wa.me/?text=…` for a message. Three copies plus an inline one.
- where: `app/(agents)/copy.ts:172`; `app/staff/promo-codes/share-messages.ts:106`; `lib/discount-code-share.ts` (`discountCodeShareLink`, used `app/discount-code/registration-form.tsx:898`); inline `app/apply/confirmation.tsx:81`; `lib/whatsapp.ts:51`
- styles: none
- nearest: none
- verdict: behaviour: one helper in `lib/` used by a kit "Share on WhatsApp" ButtonLink.
- size: S
- risk: Promo code tests on `whatsAppHref`.

**tanzania-dates-money**
- name: Display formatting (Tanzania dates, TZS, counts)
- what: `Intl.DateTimeFormat` with `Africa/Dar_es_Salaam` and sw-TZ/en-GB; `TZS 1,000` via `toLocaleString("en-US")`; `formatCount` for the live application count.
- where: `app/(agents)/copy.ts:161-170` (used `app/(agents)/students/[id]/page.tsx:86`); `app/apply/questions.tsx:52` (`tzs`, also used `app/apply/sheets.tsx:127`), `:648, :748`; `lib/live-apply.ts:34` (`formatCount`); repeated in about 20 staff files (`app/staff/**/…` `timeZone: "Africa/Dar_es_Salaam"`)
- styles: none
- nearest: form-parts (`components/kit/dates.ts`)
- verdict: behaviour: shared formatters next to `components/kit/dates.ts` (date, date-time, money, count), bilingual.
- size: M. About 25 call sites across areas.
- risk: snapshot and unit tests compare formatted strings.

**initials-helper**
- name: Initials from a name
- what: The agents' app imports `initials` from the staff shell for MenuProfileRow and ProfileHeader.
- where: `app/(agents)/agents-shell.tsx:11, 180, 218`; defined `app/staff/_new-shell/top-bar-parts.tsx:94`
- styles: none
- nearest: avatars, profile-row
- verdict: behaviour: belongs with Avatar / MenuProfileRow in the kit (they take `initials` but do not make them).
- size: S
- risk: none.

### Discount code pages (`app/discount-code/`) and what they share with the Admission form

**public-page-frame**
- name: Public page frame (lavender wash, one column)
- what: The full-height page with the lavender gradient wash and a centred 480px (640px wide) column, 16px/32px padding. There are two different gradients: the Discount code's `#f2f0fc → rgb(224 220 249/.5) → #fff`, fixed; and apply/auth/landing's Tailwind `from-blue-50 via-blue-100/50 to-white`.
- where: `app/discount-code/frame.tsx:14-23` (used `app/discount-code/page.tsx:45`, `account-shell.tsx:26`); `app/by-language/[state]/apply/page.tsx:55-56`; `components/auth-card.tsx:25`; `app/auth/confirm/confirm-form.tsx:42`; `app/by-language/[state]/page.tsx:69-71`; `app/not-found.tsx:12-13`; `app/error.tsx:18-19`
- styles: Tailwind with hex colours
- nearest: none (DESIGN.md "Public pages" and "The page wash")
- verdict: layout-part: a kit `PublicPage` frame (wash token, column widths), so the wash is one token.
- size: S
- risk: cached pages (landing, forgot password) render the frame statically; keep it a server component.

**handmade-task-card**
- name: Task card drawn in Tailwind
- what: 32px corners (40px from 640px, 26px under 330px), Paper, the indigo lift, 20/28px padding: the TaskCard, copied as a Tailwind string.
- where: `app/discount-code/frame.tsx:12` (`CARD`, used `account-shell.tsx:30`, `registration-form.tsx:552, 916`, `self-confirm-flow.tsx:227`); `app/apply/admission-form.tsx:959`
- styles: Tailwind `rounded-[32px] … shadow-[0_30px_80px_-15px_rgb(9_0_187/0.25)]`
- nearest: task-finished (TaskCard)
- verdict: use-kit: TaskCard (its 32px/24×18 phone padding is the same rule).
- size: S
- risk: the 330px step-down exists only in the copies; check TaskCard at 320px.

**old-buttons**
- name: shadcn / hand-made buttons on public pages
- what: Orange `ui/button variant="orange"` pills (44–52px, Exo italic, own shadow and hover rise) as the main action. Hand-made outlined red pills ("Yes, clear the form"), with hex `#c81e1e`. Solid indigo filled Sign out buttons (`bg-blue-600`), which no kit button allows.
- where: orange: `components/auth-fields.tsx:16-19` (`AUTH_SUBMIT`, used `app/auth/login-form.tsx:131`, `app/auth/forgot-password-flow.tsx:110, 367`, `app/auth/reset-password/reset-password-form.tsx:119`, `app/discount-code/link-request-form.tsx:107`); `app/discount-code/registration-form.tsx:965-971`; `app/auth/confirm/confirm-form.tsx:111-116`; `app/by-language/[state]/page.tsx:101-109`; `app/not-found.tsx:28-38`; `app/error.tsx:28-37`; dead `app/discount-code/account-off.tsx:38-44`. Red: `app/discount-code/registration-form.tsx:859-867` (`dc-clear`); `app/apply/sheets.tsx:165-170`. Indigo filled: `app/discount-code/account-message.tsx:36-41` (SignOutNotice); `app/auth/other-session-notice.tsx:22-26`. Apply outlined 64px WhatsApp: `app/apply/confirmation.tsx:80-88`
- styles: Tailwind on `buttonVariants`
- nearest: buttons
- verdict: old-part: replace with kit `Button`/`ButtonLink` (`go` wide with chevron, `bad` wide, `ghost` wide). Filled indigo becomes `go` or `ghost`.
- size: M. About 15 sites across 11 files; the error page needs a client Button.
- risk: `tests/unit/import-guard.test.ts` lists `ui/button`; e2e click by name.

**lucide-icons**
- name: lucide icons on public pages
- what: lucide line icons (grey or indigo, 1.5–2px) where set 1 has the same icon: Phone, MessageCircle (chat), Copy, Check, ChevronRight (right), ChevronDown (down), Plus, Lock, Eye/EyeOff, User, Mail, CalendarDays (calendar), Tag, Clock, CircleAlert (alert), Share2. Mail, Share2 and Clock need checking against the registry.
- where: `app/discount-code/registration-form.tsx:3`; `app/discount-code/self-confirm-flow.tsx:3`; `app/discount-code/link-request-form.tsx:3`; `app/discount-code/set-password/set-password-form.tsx:3`; `app/auth/login-form.tsx:3`; `app/auth/forgot-password-flow.tsx:3`; `app/auth/confirm/confirm-form.tsx:3`; `components/auth-fields.tsx:3`; `app/apply/questions.tsx:3`; `app/apply/sheets.tsx:3`; `app/apply/confirmation.tsx:3`; `app/by-language/[state]/page.tsx:1`; `components/ui/sonner.tsx` (toast icons); dead `app/discount-code/account-off.tsx`, `students/dashboard.tsx`, `students/waiting.tsx`
- styles: lucide props
- nearest: icons
- verdict: old-part: replace with `Icon` from `@/components/icons` (`phone`, `chat`, `copy`, `check`, `right`, `down`, `plus`, `lock`, `eye`, `eye-off`, `user`, `calendar`, `tag`, `alert`, `info`); add `mail`, `clock`, `share` to the registry if missing. `FieldInput`'s `icon` and `NoticeBox`'s `icon` props accept a node, which is how lucide gets in; narrow them to `IconName`.
- size: M. 13 live files.
- risk: ESLint only forbids lucide under `app/staff/`; widening the rule will fail the build until all are moved.

**sonner-toasts**
- name: shadcn toasts on public pages
- what: `toast()` from `sonner` straight, shown by the shadcn `ui/sonner` Toaster mounted in the root layout (lucide icons, shadcn tokens, top-right default), not the kit toast.
- where: `app/layout.tsx:6, 60`; `app/apply/admission-form.tsx:2, 741, 971, 1114`; `app/discount-code/registration-form.tsx:6, 311, 864`; dead `app/discount-code/students/dashboard.tsx:5`
- styles: `components/ui/sonner.tsx`
- nearest: toast
- verdict: old-part: use the kit `toast` and mount the kit `Toaster` in the public layouts; then drop `ui/sonner`.
- size: S
- risk: two Toasters exist; the kit one has its own `id`, so moving the root one needs care for the staff shell.

**bottom-sheet-use**
- name: Guided-form BottomSheet on public pages
- what: The Admission form's class, offer and start-over sheets and the Discount code start-over sheet use `guided-form/bottom-sheet`, which README says to replace with the kit Sheet.
- where: `app/apply/sheets.tsx:44, 124, 161`; `app/discount-code/registration-form.tsx:855`; dead `app/discount-code/students/dashboard.tsx`
- styles: `components/guided-form/bottom-sheet.tsx`, guided-form.css
- nearest: sheet
- verdict: use-kit: Sheet (bottom placement on phones).
- size: M. Three sheets plus focus tests.
- risk: e2e tests on the class sheet and start-over; Sheet's 320ms open vs. BottomSheet timing.

**start-over-sheet**
- name: "Clear the form?" confirmation
- what: A sheet with a hint, a red Note ("you will lose…"), a red outlined "Yes, clear" and a ghost "No". Drawn twice; the brand menu has a third, inline version (a Red Tint box with two buttons).
- where: `app/apply/sheets.tsx:155-178`; `app/discount-code/registration-form.tsx:855-875`; `components/brand/brand-menu.tsx:147-178`
- styles: Tailwind
- nearest: sheet, guided-form (stepper-reset)
- verdict: new-part: a shared Start over sheet in the guided form (words as props), built from Sheet, Note and Button `bad`.
- size: S
- risk: tests click "Futa fomu yote" and the sheet's buttons by name.

**optional-field-reveal**
- name: "Different WhatsApp number" reveal
- what: A small ChangeLink with a plus (closed) or down chevron (open) that opens an extra optional field under the main one; `aria-expanded`/`aria-controls`.
- where: `app/apply/questions.tsx:601-626`; `app/discount-code/registration-form.tsx:653-681`
- styles: Tailwind; lucide Plus/ChevronDown
- nearest: form-parts (Disclosure), guided-form `Reveal`
- verdict: new-part: an optional-field reveal (toggle link plus folded field), using `Reveal` for its motion.
- size: S
- risk: e2e types into `#whatsapp`.

**label-above-optional**
- name: Label above a field with "(optional)"
- what: A 15px 600 Slate Ink label above the pill field, with a regular "(optional)" after it. README lists "a label above the box" as a "Not".
- where: `app/apply/questions.tsx:551-553, 608-610, 773-775`; `app/discount-code/registration-form.tsx:660-662`
- styles: Tailwind `text-[15px] font-semibold text-slate-800`
- nearest: fields (NamedField)
- verdict: variant: Field gets an `optional` mark and an approved label position, or these become NamedFields.
- size: S
- risk: needs an owner decision, since the rule says labels go inside.

**radio-repick**
- name: Picking the already-chosen answer moves on
- what: A wrapper catches click, Space or Enter on a radio that is already checked (Chromium sends no change) and answers again, so the form moves on.
- where: `app/discount-code/registration-form.tsx:735-756`; `app/apply/admission-form.tsx:709-725`
- styles: none
- nearest: selectors (ChoiceTiles)
- verdict: behaviour: ChoiceTiles gets `onRepick` (or fires `onChange` on a re-pick).
- size: S
- risk: memory note "Space-on-checked-radio gotcha"; e2e covers it.

**form-draft-storage**
- name: Draft and step kept in sessionStorage
- what: The answers and the open step are kept in the tab's sessionStorage until Clear, Start over or a sent form, behind try/catch.
- where: `app/apply/draft.ts:91`; `app/discount-code/draft.ts:37`; `app/discount-code/flow-state.ts:26`; also `app/staff/check-in/new/draft.ts`
- styles: none
- nearest: guided-form
- verdict: behaviour: a guided-form `useFormDraft(key, shape)` hook.
- size: M. Three shapes, versioning.
- risk: unit tests on each draft file; draft keys must not change or users lose drafts.

**security-check**
- name: Quiet security check (Turnstile)
- what: The Cloudflare check runs out of sight while the form is filled. A send made before it passes waits ("Sending…") and goes on by itself. After 20s, or on failure, a wait or bad Note and a ghost "Run the check again" appear. Sign-in uses the plain widget, which shows only when a click is needed.
- where: `app/discount-code/quiet-check.tsx:45-189`, used `registration-form.tsx:833`, `self-confirm-flow.tsx:285, 657`; `components/turnstile-widget.tsx:143-350`, used `app/auth/login-form.tsx:129`, `app/auth/forgot-password-flow.tsx:109, 254`, `app/discount-code/link-request-form.tsx:100`, `app/apply/questions.tsx`
- styles: Tailwind inside turnstile-widget (`text-red-700`, `text-slate-700`, :332-347)
- nearest: none
- verdict: behaviour: a kit-owned security check (the widget plus the quiet hook), with its messages drawn as kit Notes.
- size: M
- risk: memory: turnstile e2e hook wraps `turnstile.render`; timing-sensitive.

**resend-countdown**
- name: "Send again in 0:42" countdown
- what: A 1s interval counts down from the last send; the resend button is disabled until zero and shows m:ss in tabular figures.
- where: `app/discount-code/self-confirm-flow.tsx:504-512, 536-542`; `app/auth/forgot-password-flow.tsx:253-264, 318-325`
- styles: Tailwind (ghost ContinuePill with `disabled:opacity-60`; plain text button)
- nearest: confirmation-number
- verdict: behaviour: a `useCountdown` hook plus one "Send again" button look, next to ConfirmationNumber.
- size: S
- risk: unit tests with fake timers.

**guided-part-overrides**
- name: Guided-form parts restyled by Tailwind at the call site
- what: NoticeBox set to 15px (`text-[15px]`); ContinuePill made a 52px auto-width pill at 16px (Check button) and dimmed by `disabled:opacity-60`; ChangeLink recoloured `text-slate-600`; GuidedNote's inner padding removed (`[&>.gf-item-in]:py-0`); Hint nudged with negative margins.
- where: `app/discount-code/registration-form.tsx:881-887`; `app/apply/questions.tsx:149, 172, 789`; `app/discount-code/self-confirm-flow.tsx:504`; dead `account-off.tsx:33`, `students/waiting.tsx:81, 84`
- styles: Tailwind arbitrary classes
- nearest: guided-form, note
- verdict: kit-override: each becomes a prop (`size`, `tone`) or is dropped.
- size: S
- risk: none.

**dead-discount-screens**
- name: Old Discount code account screens no route uses
- what: `AccountOffCard`, the students `MessagePicker`/`ShareCodeButton`/`Reminders` dashboard and `WaitingCode` were replaced by the agents' app (#539). They are imported only by unit tests and are full of lucide, sonner, `ui/button` and hex.
- where: `app/discount-code/account-off.tsx`; `app/discount-code/students/dashboard.tsx`; `app/discount-code/students/waiting.tsx`; tests `tests/unit/account-off-card.test.tsx`, `agent-dashboard.test.tsx`, `agent-waiting-code.test.tsx`
- styles: Tailwind
- nearest: none
- verdict: old-part: delete with their tests rather than move them.
- size: S
- risk: `students/actions.ts` and `welcome.ts` in the same folder are live (the agents' app imports them).

### Sign-in (`app/auth/`, `components/auth-card.tsx`, `components/auth-fields.tsx`)

**brand-card**
- name: Brand card (logo and indigo name band)
- what: A 400px white card, 40px corners (50px from 640px), with the indigo lift. The 130px logo sits above a 44px indigo "AL-RAHMAH COMPLEX" band in Exo italic caps, and the contents are capped at 288px; the language switch sits above the card. DESIGN.md keeps this card for sign-in, but it is not in the kit. The confirm page copies it whole; the landing page copies the logo and band; 404 and 500 copy the card.
- where: `components/auth-card.tsx:16-65` (used `app/auth/page.tsx:44, 53`, `app/auth/forgot-password-card.tsx:27`, `app/auth/reset-password/page.tsx:44`); copy `app/auth/confirm/confirm-form.tsx:42-56`; `app/by-language/[state]/page.tsx:76-89`; `app/not-found.tsx:14-21`; `app/error.tsx:20`
- styles: Tailwind with `shadow-blue-600/25`, `bg-blue-600`
- nearest: none (brand top bar's badge is the nearest look)
- verdict: new-part: a brand card in `components/brand` (logo, band, contents width), used by sign-in, landing, 404 and 500.
- size: M. Five screens, one of them cached per language.
- risk: `/auth/forgot-password` and `/` are cached static pages; `data-auth-card-contents` is read by tests.

**error-message-line**
- name: Red message line under a form
- what: Centred red Exo 12–13px text with optional "Forgot password?" and "Sign in" links under it; the Turnstile "problem" line too.
- where: `app/discount-code/account-message.tsx:10-26` (AccountMessageView, used `app/auth/forgot-password-flow.tsx:107, 271, 366`, `app/auth/reset-password/reset-password-form.tsx:117, 125`, `app/discount-code/link-request-form.tsx:94`, `set-password-form.tsx`); `app/auth/login-form.tsx:164-170`; `app/auth/other-session-notice.tsx:19`; `app/auth/confirm/confirm-form.tsx:106, 121`; `components/turnstile-widget.tsx:342-345`
- styles: Tailwind `text-red-600 font-exo text-[13px]`
- nearest: note, fields (FieldError)
- verdict: use-kit: Note `bad` (`role="alert"`) with TextLinks, or FieldError under the field it is about.
- size: S
- risk: tests read these by role alert and text.

**handmade-password-fields**
- name: Password boxes with a show/hide eye
- what: Three hand-made password fields: `auth-fields` PasswordField (44px, grey lucide lock and eye, 16px); set-password's PasswordBox (FieldInput plus an absolute 44px eye button); confirm-form's inline copy. Self-confirm uses FieldInput with a lucide Lock and no eye.
- where: `components/auth-fields.tsx:42-72` (used `app/auth/login-form.tsx:97`, `app/auth/forgot-password-flow.tsx:350, 365`, `app/auth/reset-password/reset-password-form.tsx:94, 108`); `app/discount-code/set-password/set-password-form.tsx:105-135`; `app/auth/confirm/confirm-form.tsx:72-101`; `app/discount-code/self-confirm-flow.tsx:621-646`
- styles: Tailwind `INPUT` string (`components/auth-fields.tsx:13-14`)
- nearest: password-field
- verdict: use-kit: PasswordField (lock, round eye, `aria-pressed`). It is per field; the auth forms toggle all boxes together, so it needs controlled `shown`.
- size: M. Five forms; sign-in e2e is sensitive.
- risk: e2e for sign-in, reset and set-password type by label; shared `shown` state across two boxes.

**auth-icon-field**
- name: Sign-in icon field (44px, grey icon)
- what: A 44px pill input with a 16px grey lucide icon, an sr-only label and the label as placeholder.
- where: `components/auth-fields.tsx:26-38` (used `app/auth/login-form.tsx:87`, `app/auth/forgot-password-flow.tsx:106`, `app/discount-code/link-request-form.tsx:91`)
- styles: Tailwind `INPUT`
- nearest: fields, compact-fields
- verdict: use-kit: Field `size="compact"` with `icon` (indigo, per the icon rule).
- size: S
- risk: same e2e as above.

**sent-status-line**
- name: "We sent you a link" line
- what: The form is replaced by one centred 14px slate sentence with `role="status"`.
- where: `app/discount-code/link-request-form.tsx:59-65`; `app/auth/forgot-password-flow.tsx:93-96`
- styles: Tailwind
- nearest: note
- verdict: use-kit: Note `good` (or FinishedState for the whole card).
- size: S
- risk: none.

**kit-class-important-overrides**
- name: Kit buttons forced with `!` classes
- what: Kit button classes on raw elements, forced to other sizes with Tailwind `!` (52px, 48px, 15–16px, full pill, wrapping).
- where: `app/auth/login-form.tsx:115, 150`; `app/auth/moved-notice.tsx:48`; `app/auth/reset-password/reset-password-form.tsx:72`
- styles: Tailwind `!min-h-[52px] !rounded-full !px-5 !text-[15px] !whitespace-normal`
- nearest: buttons
- verdict: kit-override: changes Button size and corners. Use ButtonLink and the approved sizes (see wide-ghost-pill, external-button-link).
- size: S
- risk: none.

**language-switch**
- name: Kiswahili | English switch
- what: A two-button segmented control that posts the language (form action, works without JavaScript), with `aria-pressed`. It can switch in place on cached pages, through `page-language`. The current language is filled indigo. Three versions: the shared component (34–44px, Tailwind `blue-600`), the brand menu's own inline group, and the language prompt's big buttons.
- where: `components/language-switch.tsx:33-79` (used `components/auth-card.tsx:28`, `app/by-language/[state]/page.tsx:73`, `app/(agents)/agents-shell.tsx:192`); `components/brand/brand-menu.tsx:117-145`; `components/brand/language-prompt.tsx:189-208`
- styles: Tailwind (`border-blue-600/30`, `bg-blue-600`, `focus-visible:ring-blue-600/40`, not the focus-ring token)
- nearest: selectors (segmented choices), tabs (TabSwitch)
- verdict: new-part: one Language switch in `components/brand` (sizes: menu, card), drawn like the segmented choices, with the `--gf-focus-ring` focus.
- size: M. Three call shapes, cookie and in-place switching.
- risk: `page-language` in-place switching on cached pages; tests on the `lang` cookie and `aria-pressed`.

### Admission form (`app/apply/`)

**apply-finish-mark**
- name: Admission form's own finish mark
- what: An inline 84px SVG green circle and tick that draw themselves, with their own keyframes and reduced-motion rules, including an `html.rm` class. The kit FinishMark says it is "the live Admission form's 84px green circle".
- where: `app/apply/confirmation.tsx:48-53`; `app/apply/apply.css:4-21, 23-29`
- styles: `app/apply/apply.css` (~26 of 30 lines; hex `#eefbf3`, `#0f7a3d`)
- nearest: finish
- verdict: use-kit: FinishMark (with the form's existing `Confetti` until v38, per DESIGN.md).
- size: S
- risk: confetti origin ref; e2e waits for the heading focus after the mark.

**admission-number-results**
- name: Admission Number rows with Copy
- what: One Whisper row per child: "Name · Admission Number" over the number in Exo 800 italic 24px. A Copy ChangeLink at the right shows "Copied" for 1.6s. Rows rise in one after another (520ms + 90ms each).
- where: `app/apply/confirmation.tsx:60-72, 114-138`; `app/apply/apply.css:22, 24, 27, 30` (`apply-number`)
- styles: Tailwind `rounded-[20px] bg-blue-50`; apply.css rise animation
- nearest: task-finished (FinishedState `results`, "each Admission Number on a Lavender Whisper row")
- verdict: variant: FinishedState `results` take an optional copy action and the staggered rise.
- size: S
- risk: e2e reads the numbers; the copy label is per number.

**already-sent-box**
- name: "Already sent" warm box
- what: A 20px-cornered orange-tint paragraph (`bg-orange-50 text-orange-950`) saying some students were already sent.
- where: `app/apply/confirmation.tsx:74-78`
- styles: Tailwind
- nearest: note
- verdict: use-kit: NoticeBox `wait`.
- size: S
- risk: none.

**joining-year-line**
- name: Joining-year line with Change
- what: A Whisper row (18px corners) with a calendar icon, "Joining in **2027**" and a ChangeLink at the right that opens year tiles under it. It wraps and centres under 380px.
- where: `app/apply/questions.tsx:402-422`
- styles: Tailwind `rounded-[18px] bg-blue-50 … text-blue-950`; lucide CalendarDays
- nearest: summary-rows, note
- verdict: new-part: an inline fact row with a Change action, which other guided forms could use for any default answer.
- size: S
- risk: e2e "Change year" by name.

**fee-summary**
- name: Interview fee breakdown
- what: Rows per child (name, then the fee, the standard fee struck through and an ⓘ InfoButton when discounted), a total on an orange-tint box (18px corners, hex `#fff4ec`, `#6b2a00`), a green "you save" line and a hint.
- where: `app/apply/questions.tsx:636-666`
- styles: Tailwind with hex
- nearest: sections-kv (KeyValueList has a total row in Table only), offer and price (PriceAnchor)
- verdict: new-part: a fee summary (rows, total, saving) beside PriceAnchor under "Offer and price".
- size: M. Money alignment rules plus the offer link.
- risk: unit tests on the fee amounts by text.

**offer-details-sheet**
- name: Offer details sheet body
- what: A green tint box with the saving in Exo 800 italic 26px, then a list of four icon-led lines (clock, alert, user, calendar) in 15px, then an OK button.
- where: `app/apply/sheets.tsx:118-152`
- styles: Tailwind with hex (`#eefbf3`, `#0b5a2d`, `#0f7a3d`); lucide icons
- nearest: note, offer and price
- verdict: new-part: an icon list (icon then one line, repeated) and a "saving" box under Offer and price.
- size: S
- risk: none.

**class-sheet-handmade**
- name: Class sheet drawn by hand
- what: A three-level sliding tab track (indigo pill moving under the chosen level, arrow keys) and a 2- or 3-across grid of 56px class tiles, inside BottomSheet.
- where: `app/apply/sheets.tsx:20-103` (tablist :53-77, tiles :80-95)
- styles: Tailwind (`bg-blue-50`, `bg-blue-600`, `border-blue-600/22`)
- nearest: class-picker
- verdict: use-kit: ClassPicker inside the kit Sheet (staff check-in and the family sheet already do).
- size: S
- risk: e2e picks a class by tab and tile name.

**student-subhead**
- name: Student sub-heading with Remove
- what: Within the Students group, each child gets a 15px 600 heading (focusable) with a small Remove ChangeLink at the right, recoloured slate.
- where: `app/apply/questions.tsx:164-176`
- styles: Tailwind
- nearest: guided-form (GuidedHead `aside`)
- verdict: variant: GuidedHead `level={3}` (a smaller head with its aside).
- size: S
- risk: focus moves to `#kh-<card>` after a removal.

**field-with-button**
- name: Code box with a Check button beside it
- what: The CodeBox and a ghost "Check" pill side by side; the pill drops under the box below 380px.
- where: `app/apply/questions.tsx:776-792`
- styles: Tailwind, plus an override on ContinuePill (see guided-part-overrides)
- nearest: names-codes (CodeBox), fields
- verdict: variant: CodeBox/Field gets a `trailing` action.
- size: S
- risk: none.

**notice-pending**
- name: "Checking the code…" note with a spinner
- what: NoticeBox `info` whose icon is the button spinner (`gf-btn-spin`).
- where: `app/apply/questions.tsx:711-713`
- styles: guided-form.css `gf-btn-spin`
- nearest: note
- verdict: variant: NoticeBox/Note `pending` (spinner icon, `role="status"`).
- size: S
- risk: none.

**live-announcer**
- name: Polite announcer for step changes
- what: An sr-only `aria-live` paragraph that is emptied and refilled 40ms later, so a step change is read out; focus moves with small timeouts.
- where: `app/apply/admission-form.tsx:284, 438-445, 1094-1096`; similar in `app/staff/check-in/new/register-students.tsx`
- styles: none
- nearest: guided-form
- verdict: behaviour: a guided-form `useAnnounce()` hook.
- size: S
- risk: screen-reader e2e expectations; timing.

**step-in-address-and-cookie**
- name: Step in the address; remembered Discount code
- what: The open step is written to the address with `history.replaceState`, so Back and a reload return to it. The Discount code from a referral link is remembered in a cookie and read back on the next visit.
- where: `app/apply/admission-form.tsx:210, 307, 352, 423, 468, 796, 849`; `lib/referral-link.ts` (`discountCodeCookie`, `rememberedDiscountCode`)
- styles: none
- nearest: list-foot (RowsChip remembers a cookie the same way)
- verdict: behaviour: a guided-form helper for the step in the address; the remembered-cookie pattern sits with RowsChip's as one kit helper.
- size: M
- risk: referral attribution depends on the cookie; do not change its name or lifetime.

**reduced-motion-handling**
- name: Reduced motion and buzz
- what: `prefersReducedMotion()` gates timers (200ms commits) and confetti; `buzz()` vibrates on a phone; apply.css has its own `prefers-reduced-motion` block and an `html.rm` class.
- where: `app/apply/admission-form.tsx:658, 669, 705, 733`; `components/guided-form/motion.ts`; `app/apply/apply.css:25-30`
- styles: apply.css 6 lines
- nearest: none (DESIGN.md "Motion")
- verdict: behaviour: one kit motion helper (and one `rm` rule) for staff and public.
- size: S
- risk: check what sets `html.rm` before removing it.

### Landing page, 404, 500, root layout

**error-page-state**
- name: 500 page state
- what: A card with a title, a sentence in both languages, an orange Try again (`ui/button`) and a reference line in mono. It has no illustration.
- where: `app/error.tsx:18-48`
- styles: Tailwind
- nearest: empty-state (`oops`)
- verdict: use-kit: EmptyState `oops` with a kit Button (DESIGN.md Error state), inside the brand card.
- size: S
- risk: `error.tsx` must stay a client component and light.

**shadcn-ui-files**
- name: `components/ui/*` (shadcn)
- what: Who imports each file today:
  - `ui/button`: 5 live screens (`app/auth/confirm/confirm-form.tsx`, `app/by-language/[state]/page.tsx`, `app/discount-code/registration-form.tsx`, `app/error.tsx`, `app/not-found.tsx`) plus `components/auth-fields.tsx`, and the dead `app/discount-code/account-off.tsx` and `students/dashboard.tsx`; inside `ui/`, `alert-dialog`, `calendar`, `dialog`, `sheet` import it; `tests/unit/import-guard.test.ts` names it.
  - `ui/sonner`: `app/layout.tsx` only.
  - No importer outside `components/ui/` itself: `alert-dialog`, `alert`, `badge`, `calendar`, `card`, `checkbox`, `collapsible`, `dialog`, `dropdown-menu`, `input`, `label`, `popover`, `radio-group`, `scroll-area`, `select`, `sheet`, `skeleton`, `table`, `textarea`, `tooltip` (20 files). The kit's `./button`, `./calendar` and so on are its own files, not these.
- where: `components/ui/*.tsx`
- styles: shadcn, lucide
- nearest: buttons, toast
- verdict: old-part: delete the 20 unused files now; remove `ui/button` and `ui/sonner` once old-buttons and sonner-toasts are done.
- size: S
- risk: DESIGN.md and README still mention `ui/button` variants; update the docs together. AGENTS.md says shadcn components are added via CLI into `components/ui/`; ask whether the folder itself should go.

**motion-provider**
- name: Motion provider (framer-motion `m.*`)
- what: LazyMotion plus MotionConfig `reducedMotion="user"` around the staff and design layouts only; nothing in this area uses it.
- where: `components/motion-provider.tsx:15-21`; used `app/staff/layout.tsx`, `app/design/layout.tsx`
- styles: none
- nearest: none
- verdict: behaviour: belongs in the kit with the motion rules, or goes away if nothing uses `m.*`.
- size: S
- risk: other areas' screens may use `m.*`.

### Kit neighbours with no catalogue entry (`components/guided-form/`, `components/brand/`)

The catalogue test only checks `components/kit/` (`tests/unit/design-site-catalog.test.ts:27`), so nothing fails for these.

**brand-top-bar-menu**
- name: Brand top bar and its menu
- what: `BrandTopBar` (44 | 1fr | 44 grid: round logo link, indigo badge with step-down text, Menu button) and `BrandMenu` (language, "Futa fomu yote" with an inline confirm), `catchMenuButton`, `BRAND_COPY`/`BADGE_TEXT`, and the server helper `languagePromptNeeded`. DESIGN.md has a "Brand top bar" section, but there is no part, card or page for it.
- where: `components/brand/brand-top-bar.tsx`, `brand-menu.tsx`, `copy.ts`, `language-cookie.ts`, `index.ts`; used `app/apply/admission-form.tsx:951`, `app/discount-code/registration-form.tsx` (topBar), `app/discount-code/account-shell.tsx:27`
- styles: guided-form.css `gf-top`, `gf-mark`, `gf-menu…`; Tailwind in brand-menu (hex `#c81e1e`)
- nearest: top-bar-swap, shell
- verdict: not-catalogued: needs a part "Brand top bar" with its menu in every state.
- size: M. Menu open, the clear confirm, both badges.
- risk: the menu's inline confirm duplicates start-over-sheet.

**language-prompt**
- name: First-visit language card
- what: A card that grows out of the Menu button over a frosted backdrop, with an illustrated phone hint drawn in CSS spans; it waits for a pick, then shrinks back and pops the button.
- where: `components/brand/language-prompt.tsx` (used inside BrandTopBar)
- styles: guided-form.css `gf-lp…`, `gf-ld…`
- nearest: none
- verdict: not-catalogued
- size: S
- risk: motion timing; e2e dismisses it on first visit.

**logo-loader-mark**
- name: Logo loader and logo mark
- what: The emblem drawn from paths (`emblem-paths.ts`) as a still mark and an animated loader (CSS module). No screen uses either; only `tests/unit/ui-states.test.tsx`.
- where: `components/brand/logo-loader.tsx`, `logo-loader.module.css`, `logo-mark.tsx`, `emblem-paths.ts`
- styles: `logo-loader.module.css` (99 lines)
- nearest: loading-state
- verdict: not-catalogued: give them a part or remove them.
- size: S
- risk: none.

**bottom-sheet-file**
- name: Guided-form BottomSheet and `trapTab`
- what: The public bottom sheet with focus trap; README says the kit Sheet replaces it.
- where: `components/guided-form/bottom-sheet.tsx`
- styles: guided-form.css
- nearest: sheet
- verdict: not-catalogued: retire it after bottom-sheet-use.
- size: S
- risk: as bottom-sheet-use.

**code-picker**
- name: Code picker (type-ahead over Discount/Promo codes)
- what: `CodePicker` plus `code-list.ts` (`codeKey`, `completeCode`, `filterCodeOptions`, `sortCodeOptions`); used by staff check-in.
- where: `components/guided-form/code-picker.tsx`, `code-list.ts`; used `app/staff/check-in/new/questions.tsx`
- styles: guided-form.css `gf-cp-…`
- nearest: type-ahead
- verdict: not-catalogued
- size: S
- risk: staff check-in tests.

**form-confetti**
- name: Admission form confetti burst
- what: 70 pieces from the mark over 2.6s after 820ms; DESIGN.md keeps it for the Admission form until v38.
- where: `components/guided-form/confetti.tsx`; used `app/apply/confirmation.tsx:54`
- styles: inline/canvas
- nearest: finish
- verdict: not-catalogued: list it under Finish, or retire it for `rainConfetti`.
- size: S
- risk: none.

**guided-icon**
- name: Guided-form `Icon`
- what: A second icon renderer over the shared registry: both lines in the text colour, no active state. It has its own inline `menu` path (`FORM_ONLY_MARKUP`), against the rule "never draw it inline".
- where: `components/guided-form/icons.tsx`; used across guided-form and as `Icon as GuidedIcon` in staff (`app/staff/check-in/new/questions.tsx`, `app/staff/family/detail-sheets.tsx`, `app/staff/applicants/[id]/father-school.tsx`)
- styles: guided-form.css `gf-icon`
- nearest: icons
- verdict: not-catalogued: fold into `components/icons` (a `plain` tone) and move the menu path into the registry.
- size: S
- risk: icon colour on public pages changes if it takes the two-colour look.

**keep-in-view**
- name: Keep the focused field above the phone keyboard
- what: `KeepFocusInView` (mounted for every page in the root layout), `useKeepFocusInView` and `keepInView`.
- where: `components/guided-form/keep-in-view.ts`; used `app/layout.tsx:59`, `app/apply/admission-form.tsx`, `app/staff/check-in/new/register-students.tsx`
- styles: none
- nearest: none
- verdict: not-catalogued: a behaviour part on the design site (memory v0.163.1).
- size: S
- risk: global effect on every page.

**motion-helpers**
- name: `buzz`, `foldMs`, `prefersReducedMotion`
- what: Vibration, fold timing and the reduced-motion check.
- where: `components/guided-form/motion.ts`; used `app/apply/admission-form.tsx`, `components/kit/confetti.ts`
- styles: none
- nearest: none
- verdict: not-catalogued
- size: S
- risk: none.

**switch-row-reveal**
- name: `SwitchRow` and `Reveal`
- what: A labelled switch row (unused by screens) and the height-folding `Reveal` (used by apply and the staff family sheet).
- where: `components/guided-form/switch-row.tsx`; `Reveal` used `app/apply/questions.tsx:513`, `app/staff/family/detail-sheets.tsx`
- styles: guided-form.css `gf-reveal`
- nearest: form-parts (Switch, Disclosure)
- verdict: not-catalogued: catalogue `Reveal`; remove `SwitchRow` or point it at the kit Switch.
- size: S
- risk: none.

**typing-helpers**
- name: Name and code typing helpers
- what: `cleanName`, `formatCode`, `formatAgentCode`, `hasTwoNames`, `typeInNameBox`, `AGENT_CODE_PATTERN`.
- where: `components/guided-form/typing.ts`; `formatAgentCode` used `app/staff/agents/agent-fields.tsx`
- styles: none
- nearest: names-codes
- verdict: not-catalogued: list them under Names and codes.
- size: S
- risk: none.

**offer-price-parts**
- name: Offer and price parts
- what: `OfferNote` (pulsing orange note), `PriceAnchor` (full fee vs. saving halves), `InfoButton` (ⓘ, 22px drawn, 44px target), `LiveCountPill` (bumping live count). DESIGN.md has "Offer and price (Admission form)", but only `OfferPill` appears on a card.
- where: `components/guided-form/controls.tsx:265-385`; used `app/apply/questions.tsx:649, 734, 752`, `app/apply/confirmation.tsx:91-95`
- styles: guided-form.css; Tailwind with `text-orange-700`
- nearest: none
- verdict: not-catalogued: one part "Offer and price".
- size: S
- risk: urgency lines must stay true (DESIGN.md).

**guided-exports-no-card**
- name: Other guided-form exports with no card
- what: `AgentCodeBox` (Discount code sign-up), `FatherNameBoxes` (staff applicant), `GuidedNote` (free row in the stack), `FieldInput` (the base of kit `Field`, which screens use straight to pass lucide icons).
- where: `components/guided-form/names.tsx`, `stack.tsx:203-210`, `controls.tsx:79`; used `app/discount-code/registration-form.tsx`, `app/staff/applicants/[id]/father-school.tsx`, `app/apply/questions.tsx`, `app/discount-code/*`
- styles: guided-form.css
- nearest: names-codes, guided-form, fields
- verdict: not-catalogued: show them on the existing cards; steer screens from `FieldInput` to `Field`.
- size: S
- risk: none.

## Files read

Read in full or grepped line by line for markup, classes, imports and behaviour:

- Agents' app: `app/(agents)/agents-shell.tsx`, `agents.css`, `layout.tsx`, `bell-state.ts` (grep), `copy.ts` (grep for helpers), `year.ts` (grep), `home/page.tsx`, `home/share-actions.tsx`, `home/year-chip.tsx`, `reminders/page.tsx`, `students/page.tsx`, `students/[id]/page.tsx`, `students/[id]/reminder-actions.tsx`, `students/[id]/not-found.tsx`.
- Discount code: `frame.tsx`, `layout.tsx`, `page.tsx`, `account-shell.tsx`, `account-message.tsx`, `account-off.tsx`, `quiet-check.tsx`, `registration-form.tsx`, `self-confirm-flow.tsx`, `link-request-form.tsx`, `set-password/page.tsx`, `set-password/set-password-form.tsx`, `students/dashboard.tsx` (grep), `students/waiting.tsx` (grep), `draft.ts`, `flow-state.ts` (grep for storage).
- Sign-in: `app/auth/page.tsx`, `layout.tsx`, `login-form.tsx`, `moved-notice.tsx`, `other-session-notice.tsx`, `forgot-password-card.tsx`, `forgot-password-flow.tsx` (grep), `reset-password/page.tsx`, `reset-password/reset-password-form.tsx`, `confirm/page.tsx`, `confirm/confirm-form.tsx`; `components/auth-card.tsx`, `components/auth-fields.tsx`.
- Admission form: `app/apply/apply.css`, `admission-form.tsx` (grep, render 940–1127), `confirmation.tsx`, `questions.tsx` (grep, blocks 120–190, 395–440, 636–843), `sheets.tsx` (grep), `live.ts` (head), `draft.ts` (grep).
- Landing and language pages: `app/by-language/[state]/page.tsx`, `apply/page.tsx`, `auth/layout.tsx`, `auth/forgot-password/page.tsx`, `agents-auth/layout.tsx`, `agents-auth/forgot-password/page.tsx`; `app/layout.tsx`, `app/not-found.tsx`, `app/error.tsx`.
- Shared: `components/language-switch.tsx`, `document-language.tsx`, `page-language.tsx` (grep), `turnstile-widget.tsx` (grep), `motion-provider.tsx`; every `components/ui/*.tsx` by import search; `components/ui/sonner.tsx` read.
- Kit neighbours: `components/guided-form/index.ts`, `icons.tsx`, `switch-row.tsx` (grep), `stack.tsx` (GuidedNote), `controls.tsx` (CallOffice, StepIcon, InfoButton, export list); `components/brand/index.ts`, `brand-top-bar.tsx` (grep), `brand-menu.tsx` (grep), `language-prompt.tsx` (grep), and the users of `logo-loader.tsx`, `logo-mark.tsx`.
- Kit reference: `components/kit/index.ts`, `README.md` (first 150 lines), `card.tsx`, `states.tsx`, `button.tsx`, `toast.tsx` (head), `agents-parts.css` (selectors), `class-picker.tsx` (head), `list-tools.tsx` (exports); `lib/design-site/catalog.ts`; DESIGN.md Layout and Components (and Icons, Illustrations); `app/design/_kit/*` searched for which exports have cards.

Not read in full, and why:
- `app/(agents)/copy.ts`, `app/discount-code/copy.ts`, `account-copy.ts`, `link-request-copy.ts`, `self-confirm-copy.ts`, `students/copy.ts`, `app/auth/copy.ts`, `app/apply/copy.ts`: copy text, out of scope (helpers grepped).
- `app/discount-code/actions.ts`, `link-request-actions.ts`, `self-confirm-actions.ts`, `self-confirm-browser.ts`, `outcome.ts`, `set-password/actions.ts`, `students/actions.ts`, `students/welcome.ts`, `app/auth/actions.ts`, `sms-reset-actions.ts`, `callback/route.ts`, `confirm/actions.ts`, `reset-password/actions.ts`, `app/apply/actions.ts`, `outcome.ts`, `flow.ts`, `price-anchor.ts`: server actions, data and flow logic, out of scope.
- `components/vercel-insights.tsx`: analytics, no UI.
- `components/guided-form/guided-form.css`, `confirmation-number.css`, `bottom-sheet.tsx`, `code-picker.tsx`, `type-ahead-field.tsx`, `progress-bar.tsx`, `names.tsx`: read only to place exports. They are kit files, and auditing their internals is outside "screens".
- `components/brand/logo-loader.module.css`, `emblem-paths.ts`: only checked for users.

## Cross-area notes

- **`ag-` prefix in staff.** `app/staff/agents/*` and `app/staff/group-links/page.tsx` use `ag-tel`, `ag-link`, `ag-p`, `ag-quiet` from a staff stylesheet, not `agents.css`. The same prefix means two things; check both areas before renaming.
- **Tanzania date formatting** (`timeZone: "Africa/Dar_es_Salaam"`) is written out in about 20 staff files (agents, applicants, history, payments, re-applications, roles, seats). One kit formatter would serve all of them (tanzania-dates-money).
- **WhatsApp share** is built in `app/staff/promo-codes/share-messages.ts` and `lib/whatsapp.ts` as well (whatsapp-link-helper).
- **Copy to clipboard** also appears in `app/staff/applicants/[id]/group-invitation-send.tsx` and `result-release-send.tsx`.
- **`tel:` links** are hand-made in staff (`app/staff/agents/agents-table.tsx:70`, `claim-queue.tsx:65`, `discount-fields.tsx:148`, `fee-impact.tsx:39`, `app/staff/follow-ups/page.tsx:206`). A kit phone link (TextLink `href="tel:"`) would cover them.
- **Address and session state:** `history.replaceState` (step in the address) and sessionStorage drafts are also in `app/staff/check-in/new/*`, `app/staff/interviews/interviews-board.tsx`, `app/staff/promo-codes/promo-codes.tsx` and `app/staff/_new-shell/scroll-memory.ts`.
- **Guided-form behaviours** (announcer, radio re-pick, keep-in-view, start-over sheet, draft storage) are repeated in staff Register students and Check-in.
- **The staff shell's `Bell`** hard-codes English words; once it takes props (agents-bell), the agents' copy goes.
- **Staff screens import `Icon as GuidedIcon`** from the guided form (`check-in/new/questions.tsx`, `family/detail-sheets.tsx`, `applicants/[id]/father-school.tsx`), a second icon renderer next to `components/icons`.
- **`kit-pop` / `kit-pop-pos`** classes are used by hand outside the kit (agents' menu); other areas may do the same with base-ui Popover directly.
- **`components/ui/`**: no file in `components/kit/` imports `@/components/ui/*` (the kit's `./button`, `./calendar` etc. are its own files). Only the README's "Use this, not that" table and DESIGN.md still name `ui/*`; they need updating when the folder goes.

```json
[
  {"id":"agents-bell","name":"Agents' bell with news pip","verdict":"variant","nearest":"shell","size":"M","screens":["agents shell"],"files":["app/(agents)/agents-shell.tsx","app/staff/_new-shell/top-bar-parts.tsx","app/staff/_new-shell/new-shell.css"]},
  {"id":"account-menu","name":"Account menu popover","verdict":"new-part","nearest":"profile-row","size":"M","screens":["agents shell"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/agents.css"]},
  {"id":"menu-item-danger","name":"Red menu item","verdict":"new-part","nearest":"filter-menu","size":"S","screens":["agents shell","brand menu"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/agents.css","components/brand/brand-menu.tsx"]},
  {"id":"agents-top-search","name":"Agents' top bar search form","verdict":"variant","nearest":"shell","size":"S","screens":["agents shell"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/agents.css"]},
  {"id":"filled-red-button","name":"Filled red Sign out button","verdict":"kit-override","nearest":"buttons","size":"S","screens":["agents shell"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/agents.css"]},
  {"id":"sheet-confirm-no-body","name":"Confirmation sheet with no body","verdict":"variant","nearest":"sheet","size":"S","screens":["agents shell"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/agents.css"]},
  {"id":"stat-tiles","name":"Linked stat tiles","verdict":"variant","nearest":"stat-card","size":"M","screens":["agents Home"],"files":["app/(agents)/home/page.tsx","app/(agents)/agents.css"]},
  {"id":"card-head-action","name":"Card title with an action at its right","verdict":"variant","nearest":"cards-chips","size":"S","screens":["agents Home"],"files":["app/(agents)/home/page.tsx","app/(agents)/agents.css"]},
  {"id":"external-button-link","name":"Button-looking external link","verdict":"variant","nearest":"buttons","size":"S","screens":["agents Home","agents student","sign-in","reset password","moved notice"],"files":["app/(agents)/home/page.tsx","app/(agents)/home/share-actions.tsx","app/(agents)/students/[id]/reminder-actions.tsx","app/auth/moved-notice.tsx","app/auth/reset-password/reset-password-form.tsx","app/auth/login-form.tsx","app/(agents)/agents.css"]},
  {"id":"wide-ghost-pill","name":"Wide outlined pill 52px","verdict":"variant","nearest":"buttons","size":"S","screens":["agents Home","agents student","sign-in","Discount code confirmation"],"files":["app/(agents)/agents.css","app/(agents)/home/share-actions.tsx","app/(agents)/students/[id]/reminder-actions.tsx","app/auth/login-form.tsx","app/discount-code/registration-form.tsx"]},
  {"id":"message-text-box","name":"Read-only message box","verdict":"variant","nearest":"message-box","size":"S","screens":["agents Home","agents student"],"files":["app/(agents)/home/share-actions.tsx","app/(agents)/students/[id]/page.tsx","app/(agents)/agents.css"]},
  {"id":"status-word","name":"Coloured status word in a caption","verdict":"variant","nearest":"chips","size":"S","screens":["agents Students"],"files":["app/(agents)/students/page.tsx","app/(agents)/agents.css"]},
  {"id":"row-title-meta","name":"Quiet suffix after a row title","verdict":"variant","nearest":"list-row","size":"S","screens":["agents Home","agents Reminders","agents Students","Admission form"],"files":["app/(agents)/home/page.tsx","app/(agents)/reminders/page.tsx","app/(agents)/students/page.tsx","app/apply/questions.tsx","app/(agents)/agents.css"]},
  {"id":"list-card-override","name":"List in a card, padding and first line changed","verdict":"kit-override","nearest":"list-row","size":"S","screens":["agents Reminders","agents Students"],"files":["app/(agents)/reminders/page.tsx","app/(agents)/students/page.tsx","app/(agents)/agents.css"]},
  {"id":"page-header-override","name":"Page header kept on one line on a phone","verdict":"kit-override","nearest":"page-header","size":"S","screens":["agents Home","agents Students"],"files":["app/(agents)/home/page.tsx","app/(agents)/students/page.tsx","app/(agents)/agents.css"]},
  {"id":"load-more","name":"Show more button under a list","verdict":"use-kit","nearest":"pagination","size":"S","screens":["agents Students"],"files":["app/(agents)/students/page.tsx","app/(agents)/agents.css"]},
  {"id":"no-match-line","name":"Nothing matches line","verdict":"use-kit","nearest":"empty-state","size":"S","screens":["agents Students"],"files":["app/(agents)/students/page.tsx","app/(agents)/agents.css"]},
  {"id":"filter-summary-line","name":"Results/filter summary line","verdict":"new-part","nearest":"list-toolbar","size":"S","screens":["agents Students"],"files":["app/(agents)/students/page.tsx","app/(agents)/agents.css"]},
  {"id":"declined-step","name":"Declined state in place of the step track","verdict":"variant","nearest":"step-track","size":"S","screens":["agents student"],"files":["app/(agents)/students/[id]/page.tsx","app/(agents)/agents.css"]},
  {"id":"kv-separator-and-note","name":"Rule above a key-value list; quiet note","verdict":"use-kit","nearest":"sections-kv","size":"S","screens":["agents student"],"files":["app/(agents)/students/[id]/page.tsx","app/(agents)/agents.css"]},
  {"id":"mono-code-value","name":"Monospace code value","verdict":"use-kit","nearest":"code-chip","size":"S","screens":["agents profile sheet"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/agents.css"]},
  {"id":"bell-seen-memory","name":"Remembered last-opened for the bell","verdict":"behaviour","nearest":"none","size":"S","screens":["agents shell"],"files":["app/(agents)/bell-state.ts","app/(agents)/agents-shell.tsx"]},
  {"id":"finished-state-variants","name":"Result panel","verdict":"variant","nearest":"task-finished","size":"M","screens":["agents Home","Discount code confirmation","moved notice","reset password","Admission form confirmation"],"files":["app/(agents)/home/page.tsx","app/(agents)/home/share-actions.tsx","app/discount-code/registration-form.tsx","app/auth/moved-notice.tsx","app/auth/reset-password/reset-password-form.tsx","app/apply/confirmation.tsx","app/(agents)/agents.css"]},
  {"id":"icon-disc","name":"Icon in a Lavender Whisper disc","verdict":"use-kit","nearest":"sign-up-steps","size":"S","screens":["agents Home","moved notice"],"files":["app/(agents)/home/page.tsx","app/auth/moved-notice.tsx","app/(agents)/agents.css"]},
  {"id":"screen-title","name":"Big task title","verdict":"new-part","nearest":"task-finished","size":"S","screens":["agents Home","Discount code","sign-in","Admission form","landing","404","500"],"files":["app/(agents)/home/page.tsx","app/(agents)/home/share-actions.tsx","app/discount-code/self-confirm-flow.tsx","app/discount-code/registration-form.tsx","app/discount-code/link-request-form.tsx","app/discount-code/set-password/set-password-form.tsx","app/apply/confirmation.tsx","components/auth-card.tsx","app/auth/login-form.tsx","app/auth/confirm/confirm-form.tsx","app/by-language/[state]/page.tsx","app/not-found.tsx","app/error.tsx"]},
  {"id":"code-display","name":"Big dashed code box","verdict":"new-part","nearest":"code-chip","size":"S","screens":["agents Home (waiting)","Discount code confirmation","moved notice"],"files":["app/(agents)/home/share-actions.tsx","app/discount-code/registration-form.tsx","app/auth/moved-notice.tsx","app/(agents)/agents.css"]},
  {"id":"link-box","name":"Referral link box","verdict":"variant","nearest":"code-block","size":"S","screens":["agents profile sheet","agents Home (waiting)","Discount code confirmation"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/home/share-actions.tsx","app/discount-code/registration-form.tsx","app/(agents)/agents.css"]},
  {"id":"call-office","name":"Call-the-office line","verdict":"use-kit","nearest":"sign-up-steps","size":"S","screens":["agents Home","Discount code confirmation","forgot password","Admission form confirmation","moved notice","landing"],"files":["app/(agents)/home/share-actions.tsx","app/(agents)/home/page.tsx","app/discount-code/registration-form.tsx","app/discount-code/link-request-form.tsx","app/auth/forgot-password-card.tsx","app/apply/confirmation.tsx","app/auth/moved-notice.tsx","app/by-language/[state]/page.tsx","components/guided-form/controls.tsx","app/(agents)/agents.css"]},
  {"id":"text-links","name":"Hand-made text links","verdict":"variant","nearest":"buttons","size":"S","screens":["agents Home","agents Students","Discount code","sign-in","forgot password","reset password","confirm","landing","404","500"],"files":["app/(agents)/home/page.tsx","app/(agents)/students/page.tsx","app/discount-code/registration-form.tsx","app/discount-code/set-password/set-password-form.tsx","app/discount-code/link-request-form.tsx","app/discount-code/account-message.tsx","app/discount-code/self-confirm-flow.tsx","app/auth/forgot-password-flow.tsx","app/auth/login-form.tsx","app/auth/reset-password/reset-password-form.tsx","app/auth/confirm/confirm-form.tsx","app/auth/moved-notice.tsx","app/by-language/[state]/page.tsx","app/not-found.tsx","app/error.tsx"]},
  {"id":"copy-to-clipboard","name":"Copy with confirmation","verdict":"behaviour","nearest":"code-chip","size":"S","screens":["agents shell","agents Home","agents student","Discount code confirmation","Admission form confirmation"],"files":["app/(agents)/agents-shell.tsx","app/(agents)/home/share-actions.tsx","app/(agents)/students/[id]/reminder-actions.tsx","app/discount-code/registration-form.tsx","app/apply/confirmation.tsx"]},
  {"id":"whatsapp-link-helper","name":"WhatsApp share link builder","verdict":"behaviour","nearest":"none","size":"S","screens":["agents app","Discount code confirmation","Admission form confirmation"],"files":["app/(agents)/copy.ts","app/staff/promo-codes/share-messages.ts","lib/discount-code-share.ts","app/apply/confirmation.tsx","lib/whatsapp.ts"]},
  {"id":"tanzania-dates-money","name":"Display formatting: dates, TZS, counts","verdict":"behaviour","nearest":"form-parts","size":"M","screens":["agents student","Admission form"],"files":["app/(agents)/copy.ts","app/(agents)/students/[id]/page.tsx","app/apply/questions.tsx","app/apply/sheets.tsx","lib/live-apply.ts"]},
  {"id":"initials-helper","name":"Initials from a name","verdict":"behaviour","nearest":"avatars","size":"S","screens":["agents shell"],"files":["app/(agents)/agents-shell.tsx","app/staff/_new-shell/top-bar-parts.tsx"]},
  {"id":"public-page-frame","name":"Public page frame with lavender wash","verdict":"layout-part","nearest":"none","size":"S","screens":["Discount code","Admission form","sign-in","confirm","landing","404","500"],"files":["app/discount-code/frame.tsx","app/discount-code/page.tsx","app/discount-code/account-shell.tsx","app/by-language/[state]/apply/page.tsx","components/auth-card.tsx","app/auth/confirm/confirm-form.tsx","app/by-language/[state]/page.tsx","app/not-found.tsx","app/error.tsx"]},
  {"id":"handmade-task-card","name":"Task card drawn in Tailwind","verdict":"use-kit","nearest":"task-finished","size":"S","screens":["Discount code","Admission form"],"files":["app/discount-code/frame.tsx","app/discount-code/account-shell.tsx","app/discount-code/registration-form.tsx","app/discount-code/self-confirm-flow.tsx","app/apply/admission-form.tsx"]},
  {"id":"old-buttons","name":"shadcn and hand-made buttons on public pages","verdict":"old-part","nearest":"buttons","size":"M","screens":["sign-in","forgot password","reset password","confirm","Discount code","Admission form","landing","404","500"],"files":["components/auth-fields.tsx","app/auth/login-form.tsx","app/auth/forgot-password-flow.tsx","app/auth/reset-password/reset-password-form.tsx","app/discount-code/link-request-form.tsx","app/discount-code/registration-form.tsx","app/auth/confirm/confirm-form.tsx","app/by-language/[state]/page.tsx","app/not-found.tsx","app/error.tsx","app/apply/sheets.tsx","app/apply/confirmation.tsx","app/discount-code/account-message.tsx","app/auth/other-session-notice.tsx"]},
  {"id":"lucide-icons","name":"lucide icons on public pages","verdict":"old-part","nearest":"icons","size":"M","screens":["Discount code","sign-in","Admission form","landing"],"files":["app/discount-code/registration-form.tsx","app/discount-code/self-confirm-flow.tsx","app/discount-code/link-request-form.tsx","app/discount-code/set-password/set-password-form.tsx","app/auth/login-form.tsx","app/auth/forgot-password-flow.tsx","app/auth/confirm/confirm-form.tsx","components/auth-fields.tsx","app/apply/questions.tsx","app/apply/sheets.tsx","app/apply/confirmation.tsx","app/by-language/[state]/page.tsx","components/ui/sonner.tsx"]},
  {"id":"sonner-toasts","name":"shadcn toasts on public pages","verdict":"old-part","nearest":"toast","size":"S","screens":["Admission form","Discount code"],"files":["app/layout.tsx","components/ui/sonner.tsx","app/apply/admission-form.tsx","app/discount-code/registration-form.tsx"]},
  {"id":"bottom-sheet-use","name":"Guided-form BottomSheet on public pages","verdict":"use-kit","nearest":"sheet","size":"M","screens":["Admission form","Discount code"],"files":["app/apply/sheets.tsx","app/discount-code/registration-form.tsx"]},
  {"id":"start-over-sheet","name":"Clear the form confirmation","verdict":"new-part","nearest":"sheet","size":"S","screens":["Admission form","Discount code","brand menu"],"files":["app/apply/sheets.tsx","app/discount-code/registration-form.tsx","components/brand/brand-menu.tsx"]},
  {"id":"optional-field-reveal","name":"Different WhatsApp number reveal","verdict":"new-part","nearest":"form-parts","size":"S","screens":["Admission form","Discount code"],"files":["app/apply/questions.tsx","app/discount-code/registration-form.tsx"]},
  {"id":"label-above-optional","name":"Label above a field with (optional)","verdict":"variant","nearest":"fields","size":"S","screens":["Admission form","Discount code"],"files":["app/apply/questions.tsx","app/discount-code/registration-form.tsx"]},
  {"id":"radio-repick","name":"Picking the chosen answer again moves on","verdict":"behaviour","nearest":"selectors","size":"S","screens":["Admission form","Discount code"],"files":["app/discount-code/registration-form.tsx","app/apply/admission-form.tsx"]},
  {"id":"form-draft-storage","name":"Draft and step in sessionStorage","verdict":"behaviour","nearest":"guided-form","size":"M","screens":["Admission form","Discount code"],"files":["app/apply/draft.ts","app/discount-code/draft.ts","app/discount-code/flow-state.ts"]},
  {"id":"security-check","name":"Quiet security check","verdict":"behaviour","nearest":"none","size":"M","screens":["Discount code","sign-in","forgot password","Admission form"],"files":["app/discount-code/quiet-check.tsx","components/turnstile-widget.tsx","app/discount-code/registration-form.tsx","app/discount-code/self-confirm-flow.tsx","app/auth/login-form.tsx","app/auth/forgot-password-flow.tsx","app/discount-code/link-request-form.tsx","app/apply/questions.tsx"]},
  {"id":"resend-countdown","name":"Send again countdown","verdict":"behaviour","nearest":"confirmation-number","size":"S","screens":["Discount code self-confirm","forgot password"],"files":["app/discount-code/self-confirm-flow.tsx","app/auth/forgot-password-flow.tsx"]},
  {"id":"guided-part-overrides","name":"Guided-form parts restyled by Tailwind","verdict":"kit-override","nearest":"guided-form","size":"S","screens":["Discount code","Admission form"],"files":["app/discount-code/registration-form.tsx","app/apply/questions.tsx","app/discount-code/self-confirm-flow.tsx"]},
  {"id":"dead-discount-screens","name":"Old Discount code account screens","verdict":"old-part","nearest":"none","size":"S","screens":["none (unused)"],"files":["app/discount-code/account-off.tsx","app/discount-code/students/dashboard.tsx","app/discount-code/students/waiting.tsx"]},
  {"id":"brand-card","name":"Brand card with logo and name band","verdict":"new-part","nearest":"none","size":"M","screens":["sign-in","forgot password","reset password","confirm","landing","404","500"],"files":["components/auth-card.tsx","app/auth/page.tsx","app/auth/forgot-password-card.tsx","app/auth/reset-password/page.tsx","app/auth/confirm/confirm-form.tsx","app/by-language/[state]/page.tsx","app/not-found.tsx","app/error.tsx"]},
  {"id":"error-message-line","name":"Red message line under a form","verdict":"use-kit","nearest":"note","size":"S","screens":["sign-in","forgot password","reset password","confirm","Discount code"],"files":["app/discount-code/account-message.tsx","app/auth/login-form.tsx","app/auth/other-session-notice.tsx","app/auth/confirm/confirm-form.tsx","components/turnstile-widget.tsx"]},
  {"id":"handmade-password-fields","name":"Password boxes with show/hide eye","verdict":"use-kit","nearest":"password-field","size":"M","screens":["sign-in","forgot password","reset password","confirm","Discount code set password","Discount code self-confirm"],"files":["components/auth-fields.tsx","app/discount-code/set-password/set-password-form.tsx","app/auth/confirm/confirm-form.tsx","app/discount-code/self-confirm-flow.tsx"]},
  {"id":"auth-icon-field","name":"Sign-in icon field","verdict":"use-kit","nearest":"fields","size":"S","screens":["sign-in","forgot password","Discount code link request"],"files":["components/auth-fields.tsx","app/auth/login-form.tsx","app/auth/forgot-password-flow.tsx","app/discount-code/link-request-form.tsx"]},
  {"id":"sent-status-line","name":"We sent you a link line","verdict":"use-kit","nearest":"note","size":"S","screens":["forgot password","Discount code link request"],"files":["app/discount-code/link-request-form.tsx","app/auth/forgot-password-flow.tsx"]},
  {"id":"kit-class-important-overrides","name":"Kit buttons forced with ! classes","verdict":"kit-override","nearest":"buttons","size":"S","screens":["sign-in","moved notice","reset password"],"files":["app/auth/login-form.tsx","app/auth/moved-notice.tsx","app/auth/reset-password/reset-password-form.tsx"]},
  {"id":"language-switch","name":"Kiswahili | English switch","verdict":"new-part","nearest":"selectors","size":"M","screens":["sign-in","landing","agents menu","brand menu","language prompt"],"files":["components/language-switch.tsx","components/auth-card.tsx","app/by-language/[state]/page.tsx","app/(agents)/agents-shell.tsx","components/brand/brand-menu.tsx","components/brand/language-prompt.tsx"]},
  {"id":"apply-finish-mark","name":"Admission form's own finish mark","verdict":"use-kit","nearest":"finish","size":"S","screens":["Admission form confirmation"],"files":["app/apply/confirmation.tsx","app/apply/apply.css"]},
  {"id":"admission-number-results","name":"Admission Number rows with Copy","verdict":"variant","nearest":"task-finished","size":"S","screens":["Admission form confirmation"],"files":["app/apply/confirmation.tsx","app/apply/apply.css"]},
  {"id":"already-sent-box","name":"Already sent warm box","verdict":"use-kit","nearest":"note","size":"S","screens":["Admission form confirmation"],"files":["app/apply/confirmation.tsx"]},
  {"id":"joining-year-line","name":"Joining-year line with Change","verdict":"new-part","nearest":"summary-rows","size":"S","screens":["Admission form"],"files":["app/apply/questions.tsx"]},
  {"id":"fee-summary","name":"Interview fee breakdown","verdict":"new-part","nearest":"sections-kv","size":"M","screens":["Admission form"],"files":["app/apply/questions.tsx"]},
  {"id":"offer-details-sheet","name":"Offer details sheet body","verdict":"new-part","nearest":"note","size":"S","screens":["Admission form"],"files":["app/apply/sheets.tsx"]},
  {"id":"class-sheet-handmade","name":"Class sheet drawn by hand","verdict":"use-kit","nearest":"class-picker","size":"S","screens":["Admission form"],"files":["app/apply/sheets.tsx"]},
  {"id":"student-subhead","name":"Student sub-heading with Remove","verdict":"variant","nearest":"guided-form","size":"S","screens":["Admission form"],"files":["app/apply/questions.tsx"]},
  {"id":"field-with-button","name":"Code box with a Check button","verdict":"variant","nearest":"names-codes","size":"S","screens":["Admission form"],"files":["app/apply/questions.tsx"]},
  {"id":"notice-pending","name":"Checking note with a spinner","verdict":"variant","nearest":"note","size":"S","screens":["Admission form"],"files":["app/apply/questions.tsx"]},
  {"id":"live-announcer","name":"Polite announcer for step changes","verdict":"behaviour","nearest":"guided-form","size":"S","screens":["Admission form"],"files":["app/apply/admission-form.tsx"]},
  {"id":"step-in-address-and-cookie","name":"Step in the address; remembered Discount code","verdict":"behaviour","nearest":"list-foot","size":"M","screens":["Admission form"],"files":["app/apply/admission-form.tsx","lib/referral-link.ts"]},
  {"id":"reduced-motion-handling","name":"Reduced motion and buzz","verdict":"behaviour","nearest":"none","size":"S","screens":["Admission form"],"files":["app/apply/admission-form.tsx","components/guided-form/motion.ts","app/apply/apply.css"]},
  {"id":"error-page-state","name":"500 page state","verdict":"use-kit","nearest":"empty-state","size":"S","screens":["500"],"files":["app/error.tsx"]},
  {"id":"shadcn-ui-files","name":"components/ui shadcn files","verdict":"old-part","nearest":"buttons","size":"S","screens":["sign-in","confirm","Discount code","landing","404","500","root layout"],"files":["components/ui/button.tsx","components/ui/sonner.tsx","components/ui/alert-dialog.tsx","components/ui/alert.tsx","components/ui/badge.tsx","components/ui/calendar.tsx","components/ui/card.tsx","components/ui/checkbox.tsx","components/ui/collapsible.tsx","components/ui/dialog.tsx","components/ui/dropdown-menu.tsx","components/ui/input.tsx","components/ui/label.tsx","components/ui/popover.tsx","components/ui/radio-group.tsx","components/ui/scroll-area.tsx","components/ui/select.tsx","components/ui/sheet.tsx","components/ui/skeleton.tsx","components/ui/table.tsx","components/ui/textarea.tsx","components/ui/tooltip.tsx"]},
  {"id":"motion-provider","name":"Motion provider","verdict":"behaviour","nearest":"none","size":"S","screens":["staff layout","design layout"],"files":["components/motion-provider.tsx"]},
  {"id":"brand-top-bar-menu","name":"Brand top bar and its menu","verdict":"not-catalogued","nearest":"top-bar-swap","size":"M","screens":["Admission form","Discount code"],"files":["components/brand/brand-top-bar.tsx","components/brand/brand-menu.tsx","components/brand/copy.ts","components/brand/language-cookie.ts","components/brand/index.ts"]},
  {"id":"language-prompt","name":"First-visit language card","verdict":"not-catalogued","nearest":"none","size":"S","screens":["Admission form","Discount code"],"files":["components/brand/language-prompt.tsx"]},
  {"id":"logo-loader-mark","name":"Logo loader and logo mark","verdict":"not-catalogued","nearest":"loading-state","size":"S","screens":["none (unused)"],"files":["components/brand/logo-loader.tsx","components/brand/logo-loader.module.css","components/brand/logo-mark.tsx","components/brand/emblem-paths.ts"]},
  {"id":"bottom-sheet-file","name":"Guided-form BottomSheet","verdict":"not-catalogued","nearest":"sheet","size":"S","screens":["Admission form","Discount code"],"files":["components/guided-form/bottom-sheet.tsx"]},
  {"id":"code-picker","name":"Code picker","verdict":"not-catalogued","nearest":"type-ahead","size":"S","screens":["staff check-in"],"files":["components/guided-form/code-picker.tsx","components/guided-form/code-list.ts"]},
  {"id":"form-confetti","name":"Admission form confetti","verdict":"not-catalogued","nearest":"finish","size":"S","screens":["Admission form confirmation"],"files":["components/guided-form/confetti.tsx"]},
  {"id":"guided-icon","name":"Guided-form Icon","verdict":"not-catalogued","nearest":"icons","size":"S","screens":["Admission form","Discount code","staff check-in","staff family sheet","staff applicant"],"files":["components/guided-form/icons.tsx"]},
  {"id":"keep-in-view","name":"Keep the focused field above the keyboard","verdict":"not-catalogued","nearest":"none","size":"S","screens":["every page"],"files":["components/guided-form/keep-in-view.ts","app/layout.tsx"]},
  {"id":"motion-helpers","name":"buzz, foldMs, prefersReducedMotion","verdict":"not-catalogued","nearest":"none","size":"S","screens":["Admission form"],"files":["components/guided-form/motion.ts"]},
  {"id":"switch-row-reveal","name":"SwitchRow and Reveal","verdict":"not-catalogued","nearest":"form-parts","size":"S","screens":["Admission form","staff family sheet"],"files":["components/guided-form/switch-row.tsx"]},
  {"id":"typing-helpers","name":"Name and code typing helpers","verdict":"not-catalogued","nearest":"names-codes","size":"S","screens":["Admission form","Discount code","staff agents"],"files":["components/guided-form/typing.ts"]},
  {"id":"offer-price-parts","name":"Offer and price parts","verdict":"not-catalogued","nearest":"none","size":"S","screens":["Admission form"],"files":["components/guided-form/controls.tsx"]},
  {"id":"guided-exports-no-card","name":"Other guided-form exports with no card","verdict":"not-catalogued","nearest":"names-codes","size":"S","screens":["Discount code","Admission form","staff applicant"],"files":["components/guided-form/names.tsx","components/guided-form/stack.tsx","components/guided-form/controls.tsx"]}
]
```
