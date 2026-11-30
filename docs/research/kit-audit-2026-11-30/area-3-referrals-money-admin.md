# Area 3: agents, promo codes, group links, fees, seats, discounts, reports, roles, audit

84 findings: new-part 16, variant 23, use-kit 21, kit-override 10, behaviour 11, layout-part 3, old-part 0.
No shadcn, lucide, sonner or inline `<svg>` anywhere in this area; every icon comes from `@/components/icons`. The gaps are hand-drawn parts on top of kit parts, kit classes used raw (`kit-card-title`, `kit-sec-title`, `kit-inline`, `kit-link`, `kit-num`), and screen CSS that reaches into kit classes.
The biggest themes: a labelled field with hint and error drawn six ways; `TextLink` cannot be a link, so six screens draw their own; `Card` has no header-actions slot; `Table` and `ListRow` are restyled per screen; the unsaved-changes guard the save bar promises lives only in Roles.

Line numbers are per file. "Uses" counts are from `grep` over `app/staff/` (worktrees under `.claude/` excluded).

## Findings

### Across several screens in this area

- **id:** `labelled-field`
  - **name:** Field with its label above, hint and error under
  - **what:** A `<label>` above a kit `Field`/`TextArea`/`DateField`/`Select`, then a quiet hint line, then an error line (`p.ag-error` or `FieldError`). Rest, invalid, disabled. It is drawn six ways: label 13px Ink (`ag-label`), 13px Ink Soft (`fs-label`), 14px Ink (`st-label`, defined, unused), 12.5px Ink Soft (`ro-new label`, `ro-form label`, `rp-filter label`, `au-f label`). Hints are 12.5px (`ag-hint`, `fs-hint`, `ro-cap`) or 13px (`st-hint`). Errors are a hand `p.ag-error` in agents and `FieldError` elsewhere. The kit README lists "a label above the box" under "Not", but the form parts take a caller-placed `<label htmlFor>`, so screens keep drawing this wrapper by hand.
  - **where:** `app/staff/agents/agent-fields.tsx:51-88`; `agents/agent-invite.tsx:158-174`; `agents/agent-status-actions.tsx:114-139`; `agents/claim-queue.tsx:213-229`; `agents/discount-fields.tsx:52-80` (MoneyField), `:183-200` (ReasonField); `agents/recreate-agent.tsx:146-162`; `agents/page.tsx:204-225`; `promo-codes/promo-sheet.tsx:321-351`, `:425-470` (TextField), `:473-497` (EndsOnField); `group-links/link-form.tsx:32-36`; `group-links/page.tsx:30-32`; `fees/field-label.tsx:5`, `fees/schedule-editor.tsx:290-317`, `fees/academic-year-editor.tsx:119-135`, `fees/page.tsx:87-107`; `seats/stream-sheets.tsx:153-191`, `:421-465`, `:525-586` (NamedField + hint/FieldError); `roles/new-role-form.tsx:50-87`; `roles/role-pane.tsx:702-711`, `:809-821`; `audit/audit-filters.tsx:36-76`; `reports/_dashboard/panel-filter.tsx:121-176`. Screens: Marketing Agents, Import, Promo codes, WhatsApp groups, Fee schedule, Seats, Staff and roles, Audit, Reports.
  - **styles:** `agents/agents.css:10-13,43` (`ag-field`, `ag-label`, `ag-hint`, `ag-error`); `fees/fees.css:26-28`; `seats/seats.css:55-58`; `roles/roles.css:28,53,92`; `reports/reports.css:36`; `audit/audit.css:10-11`. About 25 lines of CSS in total.
  - **nearest:** `fields` (Field, FieldError, NamedField)
  - **verdict:** new-part: a `FormField` (label, control slot, hint, error, required mark, `aria-describedby` wiring) with one label and hint style.
  - **size:** M. Around 30 call sites, but the change at each one is mechanical.
  - **risk:** Specs find fields by label text. Keep each label's words and the `aria-describedby` order. The owner must settle "label above" against the README's "Not" before this is built.

- **id:** `text-link-href`
  - **name:** Text link that is a real link (with current and quiet states)
  - **what:** The kit `TextLink` is only a `<button>` (`components/kit/button.tsx:121-124`). Every screen draws its own underlined indigo link: `ag-link`, plus `ag-link[aria-current]` as an Ink "current" state; `rp-link`; `dr-number` (tabular); `st-name` (Ink, underline on hover); the raw `kit-link` class on a Next `Link`; `ag-tel` (inherits colour, underline on hover) for `tel:` links; `st-decline` (red, 12.5px, full width on a phone). `rp-link` hard-codes its focus ring as `rgb(9 0 187 / 0.45)` instead of `--gf-focus-ring`.
  - **where:** `agents/page.tsx:230,249`; `agents/import/page.tsx:33,49`; `agents/claim-queue.tsx:65`; `agents/create-agent.tsx:223`; `agents/invite-batch-report.tsx:27-35`; `agents/agents-table.tsx:70`; `agents/discount-fields.tsx:148`; `agents/fee-impact.tsx:39`; `group-links/page.tsx:42,51`; `reports/_dashboard/panel.tsx:84`; `reports/_dashboard/seats-by-class.tsx:51`; `discounts/review-discount.tsx:157`; `seats/streams-view.tsx:218,229`; `fees/[year]/page.tsx:52`.
  - **styles:** `agents/agents.css:38-40,58-60`; `reports/reports.css:30-31`; `discounts/discounts.css:15-18`; `seats/seats.css:11-15`. About 15 lines.
  - **nearest:** `buttons` (TextLink)
  - **verdict:** variant: `TextLink` with `href` (renders Next `Link`), `current`, `tone="quiet"` (inherit colour) and `tone="bad"`.
  - **size:** S. One component branch and about 16 swaps.
  - **risk:** `aria-current` on the invite-batch counts is read by specs. `tel:` links must stay plain `<a>`.

- **id:** `back-link-trail`
  - **name:** Way back link above the page title
  - **what:** A hand link ("Marketing Agents", "All years") sitting above `PageHeader` as the way back.
  - **where:** `agents/import/page.tsx:33-35`; `fees/[year]/page.tsx:52-54`.
  - **styles:** `agents/agents.css:119` (`ag-back`); `fees/fees.css:3` (`fs-back`).
  - **nearest:** `page-header` (TitleTrail)
  - **verdict:** use-kit: `PageHeader` with `TitleTrail` ("Marketing Agents › Import agents").
  - **size:** S. Two pages.
  - **risk:** None known.

- **id:** `card-head-actions`
  - **name:** Card header with actions on the right
  - **what:** A card whose title, caption or subtitle sit on the left with buttons or a filter on the right, so screens skip `Card title` and write `<h2|h3 className="kit-card-title">` and `kit-card-cap` by hand. Roles adds a muted "retired" title (`kit-card-title[data-retired]`) and a reason line under the actions. Reports uses an h3 under the "Dashboard" heading.
  - **where:** `seats/streams-view.tsx:134-139,149-156` (class card, Add a stream); `group-links/page.tsx:37`; `roles/role-pane.tsx:276-325` (Rename, Retire role); `reports/_dashboard/panel.tsx:13-40` (PanelHead with the filter button), used at `panel.tsx:69` and `seats-by-class.tsx:33`.
  - **styles:** `seats/seats.css:30-31` (`st-class-head`); `roles/roles.css:36-42` (`ro-head`, `ro-acts`, `ro-reason`), `:39` (retired colour); `reports/reports.css:23-26` (`rp-head`, `rp-period`). About 15 lines.
  - **nearest:** `cards-chips` (Card title/caption)
  - **verdict:** variant: `Card` gains `actions`, `titleLevel` and a `muted` title state.
  - **size:** M. Four screens, and reports passes `data-testid` on the period line.
  - **risk:** `data-testid="*-period"` in reports specs; Roles' `aria-describedby` points at the subtitle id.

- **id:** `section-heading-raw`
  - **name:** Section heading and fieldset legend in the section style
  - **what:** The `kit-sec-title` look (Exo 800 italic 15px indigo) used as a raw class on h2/h3/legend, and copied once more as `fs-legend` (same font) with `fs-sublegend` (14px 600 plus a quiet small). Roles turns `Section` into a `<fieldset class="kit-sec">` and floats the legend to keep the look.
  - **where:** `reports/_dashboard/dashboard.tsx:61`; `roles/role-rail.tsx:24`; `roles/role-pane.tsx:328-329,381-382,698`; `seats/stream-sheets.tsx:478,524,570`; `fees/schedule-editor.tsx:182,185,211,236`.
  - **styles:** `fees/fees.css:22-25`; `roles/roles.css:44-46` (fieldset hack); `reports/reports.css:3`; `roles/roles.css:12`.
  - **nearest:** `sections-kv` (Section)
  - **verdict:** variant: `Section` with `as="fieldset"` (legend), `headingLevel`, `subtitle`, and a `plain` mode without the top line.
  - **size:** S.
  - **risk:** The fieldset legend float is there for layout. Check it in Safari after the move.

- **id:** `button-pending-by-hand`
  - **name:** Pending button drawn with `disabled` and a label swap
  - **what:** Many saves set `disabled={pending}` and change the label to "Saving…", instead of `Button pending`. That drops focus and `aria-busy`, against the kit's pending contract. Some have no pending state at all (NameSheet's submit, New role's Add).
  - **where:** `agents/agent-invite.tsx:74,148`; `agents/agent-status-actions.tsx:96-103`; `agents/claim-queue.tsx:127-145,203`; `agents/create-agent.tsx:131,173`; `agents/invite-batch.tsx:79`; `agents/approve-agent.tsx:48`; `agents/recreate-agent.tsx:174`; `fees/academic-year-editor.tsx:143`; `fees/schedule-editor.tsx:267`; `seats/stream-sheets.tsx:138,388,794,877`; `roles/role-pane.tsx:778`; `roles/new-role-form.tsx:82`; `group-links` is already fine.
  - **styles:** none (kit Button).
  - **nearest:** `button-states`
  - **verdict:** use-kit: `Button pending`.
  - **size:** S.
  - **risk:** Specs that assert `toBeDisabled()` while saving.

- **id:** `inline-loading-line`
  - **name:** One-line "Finding…" loading text in a sheet
  - **what:** A quiet paragraph ("Finding the families this changes…", "Reading the sign-in…", "Reading the record…") while a sheet's data loads, sometimes with `role="status"` and sometimes without.
  - **where:** `agents/discount-fields.tsx:121-126`; `agents/fee-impact.tsx:19`; `agents/remove-sign-in.tsx:98`; `agents/recreate-agent.tsx:135`.
  - **styles:** `ag-p ag-quiet` (`agents/agents.css:13,19`).
  - **nearest:** `loading-state` (LoadingState)
  - **verdict:** variant: `LoadingState size="line"`, a small inline status with no illustration.
  - **size:** S.
  - **risk:** None known.

- **id:** `load-error-line`
  - **name:** "Could not be loaded" as a red paragraph
  - **what:** A failed read shown as a hand `p` (red `ag-error`, Ink Soft `rp-err`, red `ro-history-err`) instead of a bad `Note`. The other screens in the area use `Note tone="bad"`.
  - **where:** `group-links/page.tsx:34,35,47`; `reports/_dashboard/dashboard.tsx:84,101`; `reports/_dashboard/seats-by-class.tsx:41`; `roles/history.tsx:21`.
  - **styles:** `reports/reports.css:32`; `roles/roles.css:88`; `agents/agents.css:43`.
  - **nearest:** `note` (Note), `empty-state` (`illustration="oops"`)
  - **verdict:** use-kit: `Note tone="bad" role="alert"`.
  - **size:** S.
  - **risk:** None known.

- **id:** `row-list-lines`
  - **name:** A list of ListRows inside `<ul>`/`<ol>`
  - **what:** `ListRow` draws its Mist line only through `.kit-row + .kit-row`. Once each row is wrapped in an `<li>`, the line is gone, so every screen draws it again (`li + li`). Fees also pads the rows by 10px and makes their captions tabular.
  - **where:** `discounts/page.tsx:58`; `fees/page.tsx:65-79`; `roles/role-rail.tsx:25-53`; `reports/sibling-follow-up.tsx:119-128` (wrapped in a `div`).
  - **styles:** `discounts/discounts.css:2-3`; `fees/fees.css:6-9` (overrides `.kit-row` padding, `.kit-row-cap`); `roles/roles.css:14-15`; `reports/reports.css:44`.
  - **nearest:** `list-row`, `link-rows`
  - **verdict:** variant: a `RowList` (`ul`/`ol`, `label`) that draws the lines, plus `ListRow inset` for the 10px.
  - **size:** S.
  - **risk:** `e2e/agent-students.spec.ts` selects `kit-row` (7 times).

- **id:** `two-line-cell`
  - **name:** Table cell with a main line and a quiet line under it
  - **what:** A cell holding a value with a 12.5px quiet small under it: phone, WhatsApp and email; status Tag plus status line plus account Tag plus line; approver plus time; name plus note; band name plus classes; record title plus subtitle. One tone variant: the orange "Typed … at sign-up, not used" line (`ag-typed`).
  - **where:** `agents/agents-table.tsx:67-90,96-104,131-140`; `agents/agent-invite.tsx:17-26`; `promo-codes/promo-codes.tsx:121-124`; `fees/schedule-view.tsx:26-29`; `audit/audit-table.tsx:36-41`.
  - **styles:** `agents/agents.css:35-37,42`; `fees/fees.css:13`; `audit/audit.css:30-32,53-55`. About 10 lines.
  - **nearest:** `table`
  - **verdict:** variant: `TableColumn` gets `caption(row)` (and caption `tone`), or a kit `CellLines` part.
  - **size:** S.
  - **risk:** The audit phone layout restyles `.au-rec b/small` (see `table-phone-stack`).

- **id:** `eat-date-format`
  - **name:** Date and time in East Africa Time
  - **what:** `new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Dar_es_Salaam" })` written again in each file, for display only.
  - **where:** `agents/page.tsx:49`; `agents/access-banner.tsx:5`; `agents/claim-queue.tsx:17`; `agents/import/page.tsx:17`; `agents/remove-sign-in.tsx:13`; `group-links/page.tsx:41` (inline); `roles/history.tsx:8`; `_audit-words/format.ts:6`; also `agents/outcome.ts`, `agents/invite-outcome.ts`, `agents/invite-batch-outcome.ts`. 23 files app-wide.
  - **styles:** none.
  - **nearest:** `form-parts` (`components/kit/dates.ts`)
  - **verdict:** behaviour: `formatWhen()` and `formatDay()` in `components/kit/dates.ts`.
  - **size:** S.
  - **risk:** Unit tests snapshot the exact strings.

- **id:** `money-phone-format`
  - **name:** TZS amount and +255 phone display helpers
  - **what:** `tzs()` ("TZS 25,000") is written in `agents/discount-outcome.ts:11`, again in `agents/fee-impact.tsx:9`, as `formatShillings` in `fees/format.ts:11` and as `formatTzs` in `_audit-words/format.ts:22` (14 copies app-wide). `displayPhone()` ("+255 700 000 401") is copied three times in agents.
  - **where:** `agents/page.tsx:82`; `agents/claim-queue.tsx:24`; `agents/create-agent.tsx:25`; plus the tzs files above; also `app/staff/re-applications/format.ts:36`.
  - **styles:** none.
  - **nearest:** none
  - **verdict:** behaviour: kit formatting helpers (`formatTzs`, `formatPhone`).
  - **size:** S.
  - **risk:** The copies differ slightly (rounding, `en-US` or `en-GB` separators), so unit tests may pin each form.

- **id:** `keep-in-view-on-focus`
  - **name:** Keep the focused field above the keyboard or sheet edge
  - **what:** `onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })}`, plus an effect that scrolls the reason back into view when the families list lands above it.
  - **where:** `agents/agent-fields.tsx:69`; `agents/agent-status-actions.tsx:44-50,124`; `agents/recreate-agent.tsx:155`.
  - **styles:** none.
  - **nearest:** `guided-form` (`keepInView`, `useKeepFocusInView` in `components/guided-form/keep-in-view.ts`)
  - **verdict:** use-kit: `useKeepFocusInView`.
  - **size:** S.
  - **risk:** It interacts with the Sheet's `visualViewport` foot.

- **id:** `latest-answer-lookup`
  - **name:** Debounced lookup that keeps only the latest answer
  - **what:** A 300ms debounced server read whose older answers are dropped: `useImpact` (families a change moves) and `useCodeCheck` (is the Promo code free). The same "drop a stale answer" guard is hand-made as an `edits` counter in Add agent and a `closings` counter in NameSheet.
  - **where:** `agents/discount-fields.tsx:84-115`; `promo-codes/promo-sheet.tsx:600-627`; `agents/create-agent.tsx:43-48,77-88`; `roles/role-pane.tsx:756-806`.
  - **styles:** none.
  - **nearest:** none
  - **verdict:** behaviour: a kit hook such as `useLatest(key, load, { delay })`.
  - **size:** M.
  - **risk:** Timing. Specs wait on the "Finding…" line.

- **id:** `optimistic-saves`
  - **name:** Optimistic row value that goes back on refusal
  - **what:** `useOptimistic` shows a saved discount or a Promo state change in the row at once, and puts it back if the database refuses, with the reason in the sheet.
  - **where:** `agents/discount-sheet.tsx:42,57-70`; `promo-codes/promo-codes.tsx:34-38,76-90`.
  - **styles:** none.
  - **nearest:** none
  - **verdict:** behaviour: a documented kit pattern, or a hook, for an optimistic save with a refusal slot.
  - **size:** S.
  - **risk:** Coupled to the server action's outcome shape.

- **id:** `sheet-steps-focus`
  - **name:** One sheet that steps between views, with focus moved to the title
  - **what:** A sheet that swaps its title, body and foot without closing: Add agent (form → check → conflict → recreate), Promo code (edit ↔ share), Review discount (request ↔ refuse), Change stream (edit ↔ delete). Focus is moved by reaching into `.kit-sheet-title` (`share-view.tsx:108-110`) or by `requestAnimationFrame` to the Refuse button.
  - **where:** `agents/create-agent.tsx:112-196`; `agents/recreate-agent.tsx:37-183` (`RecreateParts`); `promo-codes/share-view.tsx:107-145`, `promo-codes/promo-sheet.tsx:76-78,276`; `discounts/review-discount.tsx:54-61,84-174`; `seats/stream-sheets.tsx:371-406`.
  - **styles:** none.
  - **nearest:** `sheet`
  - **verdict:** behaviour: `Sheet` takes a `view` key and moves focus to its title (or to a named element) when the view changes.
  - **size:** M.
  - **risk:** Sheet focus trap and return focus. `.kit-sheet-title` is an internal class.

- **id:** `confirm-sheet`
  - **name:** Confirmation sheet with no body
  - **what:** A `Sheet` used as a yes/no dialog with its words in `hint` and `{null}` as children: Approve agent, Retire/Move/Deactivate confirm, and "Save your changes?".
  - **where:** `agents/approve-agent.tsx:57-94`; `roles/role-pane.tsx:465-490,492-514`.
  - **styles:** none.
  - **nearest:** `sheet`
  - **verdict:** variant: `Sheet` with optional children, or a `ConfirmSheet` (title, hint, go/bad action, cancel).
  - **size:** S.
  - **risk:** None known.

- **id:** `action-menu`
  - **name:** Menu of actions in a popover
  - **what:** A small popover listing action buttons: agents' "More" holds a red "Remove this sign-in"; Roles' "Move to…" lists one ghost button per role, and its CSS left-aligns the kit buttons. It is laid out with Tailwind `flex flex-col gap-2`.
  - **where:** `agents/remove-sign-in.tsx:60-79`; `roles/role-pane.tsx:585-611`.
  - **styles:** Tailwind `flex flex-col gap-2`; `roles/roles.css:69` (`.ro-move .kit-btn { justify-content: flex-start }`).
  - **nearest:** `popover`, `profile-row`
  - **verdict:** new-part: a `Menu` (`MenuItem`, with a `bad` item and a disabled reason).
  - **size:** M.
  - **risk:** `PopoverClose render` wiring; the menu needs keyboard arrow handling.

- **id:** `note-title-lines`
  - **name:** Note with a bold first line and lines under it
  - **what:** A `Note` holding `<b>` then `<br/>` or stacked spans: the agent access banner, the import's bilingual refusal (English and a `lang="sw"` line), "1 row changed since you checked", the Google Sheets steps (a numbered `ol` in a note), and the Roles save outcome (message plus one line per change).
  - **where:** `agents/access-banner.tsx:22-36`; `agents/import/agent-import.tsx:76-86,165-179,237-245`; `roles/role-pane.tsx:257-274`; `seats/streams-view.tsx:56-75`.
  - **styles:** `agents/agents.css:94,114` (`ag-steps`, `ag-lines`); `roles/roles.css:35` (`ro-out-line`).
  - **nearest:** `note`
  - **verdict:** variant: `Note` gets `title` and lets its body hold lines and lists.
  - **size:** S.
  - **risk:** `data-testid="role-outcome"` wraps the Roles note.

- **id:** `change-from-to`
  - **name:** "Was → now" change value
  - **what:** An old value in quiet text, an arrow, then the new value, with an sr-only "changed to" or "saved as". Each screen draws it differently: a text arrow in Audit and Roles history, an `Icon right` or `up` in Seats, "TZS 50,000 → TZS 25,000" text in the fee impact, a mono pair in the import rows.
  - **where:** `audit/audit-table.tsx:94-108,213`; `roles/history.tsx:33-40`; `agents/import/agent-import.tsx:303-312`; `agents/fee-impact.tsx:42`, `agents/discount-fields.tsx:151`; `seats/stream-sheets.tsx:607-615,807-809`.
  - **styles:** `audit/audit.css:71-72`; `roles/roles.css:93-95`; `seats/seats.css:63-64,75-76`.
  - **nearest:** `sections-kv` (KeyValueList value)
  - **verdict:** new-part: `ChangeValue` (`from`, `to`, `label`).
  - **size:** S.
  - **risk:** Screen readers: keep the sr-only words.

- **id:** `year-picker-field`
  - **name:** Year typed in a box with "Open year"
  - **what:** A compact `Field` for a four-digit year plus a ghost "Open year" submit (a GET form). The box is narrowed by overriding `.kit-field` width. Seats already uses `Tabs` and Reports a `Select` for the same choice.
  - **where:** `group-links/page.tsx:30-32`; `fees/page.tsx:85-108`.
  - **styles:** `agents/agents.css:122-123` (`.ag-year .kit-field { width: 7rem }`); `fees/fees.css:37-38` (`.fs-year-row .kit-field { width: 8rem }`), `:34` (right-aligned through `fs-money`).
  - **nearest:** `year-chip` (`Select size="chip"`), `tabs`
  - **verdict:** use-kit: `Select` (year chip or field) over known years, or `Tabs` as on Seats.
  - **size:** S.
  - **risk:** Product: typing lets staff open a year that has no schedule yet ("New schedule"), which a list of known years does not. The owner should decide.

- **id:** `skeleton-page-stack`
  - **name:** Loading page stack
  - **what:** Every `loading.tsx` wraps `SkeletonBlock`s in `<div role="status" aria-busy style={{display:flex, flexDirection:column, gap:12|16|18|26}}>` plus an sr-only label, with header rows laid out by inline styles.
  - **where:** `agents/loading.tsx:8-27`; `agents/import/loading.tsx:7-16`; `promo-codes/loading.tsx:7-18`; `group-links/loading.tsx:7-18`; `fees/loading.tsx:6-12`; `fees/[year]/loading.tsx:6-14`; `seats/loading.tsx:6-15`; `discounts/loading.tsx:6-11`; `roles/loading.tsx:8-15`.
  - **styles:** inline `style` objects.
  - **nearest:** `skeleton`
  - **verdict:** layout-part: `SkeletonPage label="…"` (status, sr-only words, stack gap) and a `SkeletonHeader` (title plus action pills).
  - **size:** S.
  - **risk:** Reports, Roles and Audit skeletons reuse screen grid classes (`rp-grid`, `ro-grid`, `au-filters`).

- **id:** `card-body-stack`
  - **name:** Body stack under a card's title
  - **what:** Each screen adds its own gap under a titled card's title: `ag-card-body` (14px top, 14px gap), `fs-card-body` (12px top).
  - **where:** `agents/import/agent-import.tsx:155,185,236`; `agents/import/page.tsx:46`; `agents/claim-queue.tsx:61`; `agents/invite-batch-report.tsx:23`; `group-links/page.tsx:38`; `fees/schedule-view.tsx:17,40,55`; `fees/[year]/page.tsx:85`; `fees/page.tsx:86`.
  - **styles:** `agents/agents.css:116`; `fees/fees.css:5`.
  - **nearest:** `cards-chips`
  - **verdict:** layout-part: `Card` gives its children a standard stack below the title.
  - **size:** S.
  - **risk:** Small spacing shifts on every card.

- **id:** `action-error-line`
  - **name:** Red line under a row action
  - **what:** A refused row action (Approve, Send invite, Confirm or Reject claim) shows a 12.5px red `p role="alert"` under its button, inside the table cell.
  - **where:** `agents/approve-agent.tsx:51-55`; `agents/agent-invite.tsx:93-97`; `agents/claim-queue.tsx:147-151`.
  - **styles:** `agents/agents.css:41,43` (`ag-actions`, `ag-error`).
  - **nearest:** `fields` (FieldError), `toast`
  - **verdict:** use-kit: `toast(message, { tone: "bad" })`, as the rest of the area does, or `FieldError` under the button.
  - **size:** S.
  - **risk:** Specs read the refusal text in the row.

### Marketing Agents (`app/staff/agents/`)

- **id:** `agents-search-form`
  - **name:** Agents search: labelled box with a Search button
  - **what:** A GET form: the "Search agents" label above, a compact search `Field`, a ghost Search button, a hint line, and "Clear search" as a link in the filter pills. It works without JavaScript.
  - **where:** `agents/page.tsx:196-233`.
  - **styles:** `agents/agents.css:30-32` (overrides `.kit-field` flex).
  - **nearest:** `search-field` (SearchField), `list-toolbar`
  - **verdict:** use-kit: `SearchField` in the list toolbar.
  - **size:** M. The kit field filters on every letter in the browser; the list is server-paged.
  - **risk:** The server-side search and the no-JS form; search specs.

- **id:** `hand-pagination`
  - **name:** Previous · Page n of m · Next
  - **what:** Ghost Previous and Next links with "Page 2 of 5" between them.
  - **where:** `agents/page.tsx:454-470`.
  - **styles:** `agents/agents.css:111-112` (`ag-pages`).
  - **nearest:** `pagination`, `list-foot`
  - **verdict:** use-kit: `ListFoot` with `Pagination href`.
  - **size:** S.
  - **risk:** The `agentsHref` page param.

- **id:** `result-count-line`
  - **name:** "12 agents" count line above the list
  - **what:** A quiet `aria-live` paragraph with the total, and "Pending: 3 · Needs attention: 5 (…)".
  - **where:** `agents/page.tsx:304-306,333-344,437-439`.
  - **styles:** `ag-p ag-quiet ag-strong`.
  - **nearest:** `list-foot` (summary), `page-header` (TitleCount)
  - **verdict:** use-kit: `TitleCount` or the `ListFoot` summary.
  - **size:** S.
  - **risk:** `aria-live` text is asserted in specs.

- **id:** `setting-line-card`
  - **name:** Standard discount setting line
  - **what:** A card holding one line: a quiet name, a strong amount, a small quiet caption, and a Change text link on the right that opens the side sheet.
  - **where:** `agents/standard-discount-sheet.tsx:62-86`.
  - **styles:** `agents/agents.css:54-55` (`ag-standard`).
  - **nearest:** `list-row`, `answers-change`
  - **verdict:** use-kit: `Card` holding a `ListRow` (title, caption, `trailing={<TextLink>Change</TextLink>}`).
  - **size:** S.
  - **risk:** None known.

- **id:** `cell-button`
  - **name:** Quiet button in a table cell
  - **what:** A borderless button that looks like the cell text (strong amount plus quiet "standard" or "own amount"). Chrome on hover, the focus ring, 8px corners. It opens the agent's discount sheet.
  - **where:** `agents/discount-sheet.tsx:74-81`.
  - **styles:** `agents/agents.css:46-51` (`ag-cellbtn`).
  - **nearest:** `buttons` (TextLink)
  - **verdict:** new-part: `CellButton`, or `TextLink tone="plain"`.
  - **size:** S.
  - **risk:** Its `aria-label` carries the amount, and specs click it by that name.

- **id:** `code-text`
  - **name:** Code shown in monospace capitals
  - **what:** Agent and Promo codes, typed codes and import values set in `ag-mono` (and `ag-upper` in fields), inline in cells, sheet chips and hints.
  - **where:** `agents/agents-table.tsx:85-89`; `agents/approve-agent.tsx:65`; `agents/claim-queue.tsx:49`; `agents/create-agent.tsx:156`; `agents/discount-sheet.tsx:136`; `agents/agent-fields.tsx:67`; `agents/import/agent-import.tsx:305,310`; `promo-codes/promo-codes.tsx:117`; `promo-codes/promo-sheet.tsx:342`.
  - **styles:** `agents/agents.css:15,113`.
  - **nearest:** `code-chip`
  - **verdict:** variant: `CodeChip variant="plain"` (no pill, no copy), or a kit `Code` text style.
  - **size:** S.
  - **risk:** None known.

- **id:** `compact-family-list`
  - **name:** Scrolling list of families a change moves
  - **what:** A list capped at 12rem that scrolls inside the sheet, with Mist lines. Each row is a bold name, then a small quiet line: contact · tel link · fee now → after.
  - **where:** `agents/discount-fields.tsx:140-155`; `agents/fee-impact.tsx:30-45`.
  - **styles:** `agents/agents.css:63-66` (`ag-families`).
  - **nearest:** `list-row`
  - **verdict:** new-part: a compact list row (title plus caption, dense, optional max height).
  - **size:** S.
  - **risk:** It scrolls inside a scrolling sheet body, so it needs the kit scrollbar.

- **id:** `read-aloud-box`
  - **name:** "Read this to each family" box
  - **what:** A Lavender Whisper box with 16px corners: a small quiet label, then a Swahili sentence (`lang="sw"`). Discount impact shows the same sentence as a bold quote in plain text.
  - **where:** `agents/fee-impact.tsx:47-50`; `agents/discount-fields.tsx:157-162`.
  - **styles:** `agents/agents.css:68-69` (`ag-read`).
  - **nearest:** `message-box`, `note`
  - **verdict:** new-part: a "say this" box, or `Note` with a quoted-text slot.
  - **size:** S.
  - **risk:** None known.

- **id:** `disclosure-body-padding`
  - **name:** Padding added inside a boxed Disclosure
  - **what:** The screen pads the boxed `Disclosure`'s body (0 14px 14px) and sets its text colour.
  - **where:** `agents/discount-fields.tsx:139`; `promo-codes/promo-sheet.tsx:367` (`ag-two` adds `padding: 4px 14px 14px`).
  - **styles:** `agents/agents.css:67` (`ag-fold`), `:83-84` (`ag-two`).
  - **nearest:** `form-parts` (Disclosure)
  - **verdict:** kit-override: the boxed `Disclosure` should pad its own body.
  - **size:** S.
  - **risk:** Other boxed Disclosures may then get double padding.

- **id:** `money-field`
  - **name:** Amount field with TZS inside, and right-aligned figures
  - **what:** MoneyField puts "TZS" inside the start of a compact `Field` by absolute positioning and overrides the field's `padding-left: 56px`, with tabular figures. Fee schedule's amount boxes override `.kit-field` to right-aligned tabular text (`fs-money`).
  - **where:** `agents/discount-fields.tsx:33-82`, used at `agents/discount-sheet.tsx:215`, `agents/standard-discount-sheet.tsx:148`, `promo-codes/promo-sheet.tsx:353`; `fees/schedule-editor.tsx:290-307`; `fees/page.tsx:99`.
  - **styles:** `agents/agents.css:22-27`; `fees/fees.css:34`.
  - **nearest:** `fields`
  - **verdict:** variant: `Field` gets `prefix` ("TZS") and `numeric` (end-aligned, tabular).
  - **size:** S.
  - **risk:** `type="number"` with the step and max rules.

- **id:** `claim-attempt-box`
  - **name:** Claim card and its attempt boxes
  - **what:** A card per agent (name plus mono code as the title; a Pending Tag and the claim time as the caption), a "phone them" note, then one Lavender Whisper box per attempt (20px corners) holding a key-value list with Confirm, Save and send, and Reject. The box puts its buttons beside the list from 640px; the screen sets `.kit-kv { flex: 1 }`.
  - **where:** `agents/claim-queue.tsx:31-156`.
  - **styles:** `agents/agents.css:87-91` (`ag-claims`, `ag-claim-attempt`, `ag-claim-head`).
  - **nearest:** `cards-chips`, `sections-kv`
  - **verdict:** new-part: a tinted "option box" (key-value plus actions) for comparing attempts.
  - **size:** M.
  - **risk:** Claim specs select by the buttons' aria-labels.

- **id:** `import-review-row`
  - **name:** Import check row card
  - **what:** One card per sheet row (20px corners, 1.5px line): "Row 12", a class Tag, a "Changed since you checked" Tag, a reason, a `dl` of uploaded value → saved value, and a "Stored: …" line. Changed state: orange line on Orange Tint. Filtered by the FilterPills above.
  - **where:** `agents/import/agent-import.tsx:262-266,286-326`.
  - **styles:** `agents/agents.css:95-101` (`ag-import-rows`, `ag-import-row`, `ag-pre`).
  - **nearest:** `cards-chips`, `sections-kv`
  - **verdict:** new-part: a review row card (head with tags, value pairs, changed state). The student import in other areas likely needs it too.
  - **size:** M.
  - **risk:** Import specs.

- **id:** `sticky-card-foot`
  - **name:** Sticky foot at the bottom of an ordinary card
  - **what:** The import check's actions stick to the bottom of the stage scroll inside the card. Negative margins stretch the bar to the card's edges and depend on the card's 24/22px (18px on a phone) padding. A Mist line on top, Paper, the bottom corners rounded.
  - **where:** `agents/import/agent-import.tsx:268-280`.
  - **styles:** `agents/agents.css:102-106` (`ag-import-foot`).
  - **nearest:** `save-bar` (`Card fill`, `foot`)
  - **verdict:** variant: `Card foot` with `sticky` for a card that does not fill.
  - **size:** S.
  - **risk:** It breaks if the Card's padding changes.

- **id:** `csv-download`
  - **name:** Download a CSV built in the browser
  - **what:** Builds a Blob with a byte-order mark, clicks a temporary `<a download>` and revokes the URL. Used for the template and the refused rows.
  - **where:** `agents/import/agent-import.tsx:59-74,157,273,357`.
  - **styles:** none.
  - **nearest:** `form-parts` (FilePicker)
  - **verdict:** behaviour: a kit `downloadCsv(fileName, text)`. The student import likely does the same.
  - **size:** S.
  - **risk:** None known.

- **id:** `finished-focus-title`
  - **name:** Finished card's title takes focus
  - **what:** After the import confirms, an effect looks the title up by id and focuses it, so it is read out. `GuidedTask` does this itself; `FinishedState` used alone does not.
  - **where:** `agents/import/agent-import.tsx:332-340`.
  - **styles:** `agents/agents.css:107,118` (`ag-list`, `ag-left`).
  - **nearest:** `task-finished` (FinishedState)
  - **verdict:** variant: `FinishedState` gets `focusTitle` (on by default).
  - **size:** S.
  - **risk:** None known.

- **id:** `earlier-imports-list`
  - **name:** Earlier imports list
  - **what:** A plain list of file-name links, each followed by a quiet "date by who: n created, n emails added, n skipped".
  - **where:** `agents/import/page.tsx:44-60`.
  - **styles:** `agents/agents.css:108` (`ag-earlier`).
  - **nearest:** `link-rows` (ListRow href plus caption)
  - **verdict:** use-kit: `ListRow href title caption`.
  - **size:** S.
  - **risk:** None known.

- **id:** `filter-pill-counts`
  - **name:** Filter pill with a tabular count
  - **what:** The pill labels carry "(12)" or "1,024" wrapped in `<span class="ag-num">` for tabular figures. The kit says a count is part of the label text.
  - **where:** `agents/page.tsx:150-157`; `agents/import/agent-import.tsx:252-259`.
  - **styles:** `agents/agents.css:16`.
  - **nearest:** `filter-table` (FilterPills)
  - **verdict:** variant: `FilterPills` option gets `count`, drawn tabular by the kit.
  - **size:** S.
  - **risk:** Pill names with counts are read in specs.

- **id:** `filterpills-margin-override`
  - **name:** FilterPills bottom margin removed
  - **what:** `className="ag-filters"` sets `margin-bottom: 0` on the kit pill row so it sits straight on the next part.
  - **where:** `agents/page.tsx:228`.
  - **styles:** `agents/agents.css:129`.
  - **nearest:** `filter-table`
  - **verdict:** kit-override: FilterPills' own margin; let the screen's stack gap space it.
  - **size:** S.
  - **risk:** None known.

- **id:** `link-sentence-current`
  - **name:** Invite batch counts as a sentence of links
  - **what:** "sent 4, waiting 2, no email 1, failed 0", each count a link that filters the list, the current one Ink without an underline (`aria-current`).
  - **where:** `agents/invite-batch-report.tsx:20-37`.
  - **styles:** `agents/agents.css:58-59`.
  - **nearest:** `filter-table` (FilterPills with `href` and `current`)
  - **verdict:** use-kit: `FilterPills` with `href` options.
  - **size:** S.
  - **risk:** Specs follow these links by name.

### Promo codes (`app/staff/promo-codes/`)

- **id:** `open-from-address`
  - **name:** Open a record's sheet from `?open=<id>`
  - **what:** The top bar search opens a code's sheet through the address. Closing the sheet strips the param with `history.replaceState`; going Back from that address closes the sheet.
  - **where:** `promo-codes/promo-codes.tsx:45-68`.
  - **styles:** none.
  - **nearest:** `search-results`
  - **verdict:** behaviour: a kit hook `useOpenFromAddress(param, ids)`. Interviews and Applicants open sheets the same way (other areas).
  - **size:** M.
  - **risk:** Next router state against `replaceState`.

- **id:** `chipbuttons-align`
  - **name:** ChipButtons left-aligned
  - **what:** The screen overrides `.kit-chips { justify-content: flex-start }` so the message and language chips start at the left.
  - **where:** `promo-codes/share-view.tsx:54,60-61`.
  - **styles:** `agents/agents.css:76`.
  - **nearest:** `chip-buttons`
  - **verdict:** kit-override: `ChipButtons` should take `align="start"`.
  - **size:** S.
  - **risk:** None known.

- **id:** `inline-confirm`
  - **name:** Confirm that opens in place under a dashed line
  - **what:** Pause/Resume and End code open a confirm inside the sheet under a dashed line: a bold question with a quiet effect line, a reason field (Enter confirms it rather than the sheet's form), the fee impact, then "Keep as is" and a small `bad`, `warn` or `go` button at the right. Seats uses the kit's `kit-inline` class raw for its "new stream" and "add seats" blocks.
  - **where:** `promo-codes/promo-sheet.tsx:499-598`; `seats/stream-sheets.tsx:523-566,569-587`.
  - **styles:** `agents/agents.css:79-80` (`ag-inline`, `ag-inline-act`); kit `.kit-inline` (`components/kit/kit.css:541`) used without `InlineEditor`.
  - **nearest:** `side-sheet` (InlineEditor: dashed line, centred small Save/Cancel)
  - **verdict:** variant: `InlineEditor` gets a `confirm` mode (title, a variant for the action button, end-aligned actions, Enter to confirm) and a no-buttons "group" mode for Seats.
  - **size:** M.
  - **risk:** Focus moves to the reason on open; the Enter key handling.

- **id:** `code-entry-field`
  - **name:** Promo code box with a live "free or taken" line
  - **what:** A compact `Field` in mono capitals for the new code, read-only once saved. The line under it shows the live availability check (checking, free, taken, unreadable) with `role="status"`, and turns into an error line on a problem.
  - **where:** `promo-codes/promo-sheet.tsx:321-351`.
  - **styles:** `ag-mono ag-upper`, `ag-hint`/`ag-error`.
  - **nearest:** `names-codes` (CodeBox, CapitalsBox)
  - **verdict:** variant: `CapitalsBox` (or `CodeBox` with no hyphen) plus a status line state.
  - **size:** S.
  - **risk:** `typedPromoCode` normalisation.

### WhatsApp groups (`app/staff/group-links/`)

- **id:** `saved-link-block`
  - **name:** Saved group link with who set it
  - **what:** The URL in plain text, "Set by … on … (Tanzania)", and an "Open to test" link.
  - **where:** `group-links/page.tsx:39-43`.
  - **styles:** `ag-cell ag-p ag-wrap ag-quiet`.
  - **nearest:** `code-block` (CodeBlock with a label and copy), `sections-kv`
  - **verdict:** use-kit: `CodeBlock` (label "Saved link", copy) plus a `KeyValueList` for who and when.
  - **size:** S.
  - **risk:** None known.

- **id:** `year-links-nav`
  - **name:** Saved years as a row of links
  - **what:** A `<nav>` of plain year links under the card.
  - **where:** `group-links/page.tsx:51`.
  - **styles:** `agents/agents.css:125` (`ag-years`).
  - **nearest:** `tabs` (as Seats uses), `filter-table`
  - **verdict:** use-kit: `Tabs` with year links.
  - **size:** S.
  - **risk:** None known.

- **id:** `saved-status-line`
  - **name:** "Saved." status line beside the button
  - **what:** A save confirms with a paragraph: green 14px 600 `fs-saved` in Fees, plain `ag-p` in group links. The rest of the area uses `toast`.
  - **where:** `group-links/link-form.tsx:36`; `fees/academic-year-editor.tsx:63-65`; `fees/schedule-editor.tsx:130-132`.
  - **styles:** `fees/fees.css:17-18`.
  - **nearest:** `toast`
  - **verdict:** use-kit: `toast(…, { tone: "good" })`.
  - **size:** S.
  - **risk:** Specs read the status text.

### Fee schedule (`app/staff/fees/`)

- **id:** `read-edit-toggle`
  - **name:** Read-only view with Edit, swapping to a form in place
  - **what:** An "Edit amounts" or "Edit start" small ghost button over the read-only tables. Pressing it swaps the card's content for the form with Save and Cancel. A year with no schedule opens straight on the form, and the form stays until the refresh brings the new data.
  - **where:** `fees/schedule-editor.tsx:75-137`; `fees/academic-year-editor.tsx:23-70`.
  - **styles:** `fees/fees.css:16,20-31` (`fs-bar`, `fs-form`, `fs-actions`).
  - **nearest:** `side-sheet` (InlineEditor)
  - **verdict:** new-part: `EditableSection` (read slot, form slot, edit label).
  - **size:** M.
  - **risk:** Refresh timing (the comment at `schedule-editor.tsx:87-88`).

- **id:** `scroll-to-anchor`
  - **name:** Scroll to the record a search opened
  - **what:** `ScrollToAnchor` from `_new-shell` scrolls to a band, class or person whose id the top bar search put in the hash.
  - **where:** `fees/[year]/page.tsx:9,58`; `seats/page.tsx:10,85`; `roles/page.tsx:9,60`; anchor ids from `_new-shell/search-anchors` at `fees/schedule-view.tsx:26`, `seats/streams-view.tsx:133,148`, `roles/role-pane.tsx:574`.
  - **styles:** none.
  - **nearest:** `shell`
  - **verdict:** behaviour: move it into the kit next to `SearchResults`.
  - **size:** S.
  - **risk:** Shell search tests.

### Seats (`app/staff/seats/`)

- **id:** `takes-tag`
  - **name:** Boys and Girls stream tag
  - **what:** `TakesTag` passes `tone="line"`, and screen CSS repaints `.kit-chip` in the boys or girls tint with no outline. DESIGN.md's Chips table defines both tints, but `TagTone` lacks them. Reports imports this screen's component.
  - **where:** `seats/stream-sheets.tsx:35-41`; used at `seats/streams-view.tsx:169`, `seats/stream-sheets.tsx:810`, `reports/_dashboard/seats-by-class.tsx:10,112`.
  - **styles:** `seats/seats.css:19-20`.
  - **nearest:** `chips` (Tag)
  - **verdict:** kit-override: give `Tag` the `boys` and `girls` tones.
  - **size:** S.
  - **risk:** None known.

- **id:** `note-with-action`
  - **name:** Note with a button at its end
  - **what:** A wait or info `Note` whose text and a Go or ghost button share a wrapping row (Open a new stream, Send a request).
  - **where:** `seats/streams-view.tsx:53-112`.
  - **styles:** `seats/seats.css:25-26` (`st-notice` reaches into the Note's spans).
  - **nearest:** `note`
  - **verdict:** variant: `Note` gets `action`.
  - **size:** S.
  - **risk:** `tests/unit/streams-view.test.tsx:349,356` selects `.st-notice`.

- **id:** `stream-capacity-row`
  - **name:** Stream row with position, name, meter and free count
  - **what:** A grid row: a 26px Lavender Whisper position disc; the stream's name with its Takes tag and a mix line ("26 boys · 14 girls"); an 8px capacity meter; "n free" over "placed of seats" (or a Full or "Type the places" Tag); the pencil. Full state: red meter. Under 560px the meter hides.
  - **where:** `seats/streams-view.tsx:158-200`.
  - **styles:** `seats/seats.css:34-51` (`st-streams`, `st-pos`, `st-stream`, `st-count`, `st-mix`). About 18 lines.
  - **nearest:** `list-row`
  - **verdict:** new-part: `CapacityRow`.
  - **size:** M.
  - **risk:** `e2e/seats.spec.ts:166` selects `.st-pos`.

- **id:** `capacity-meter`
  - **name:** Capacity meter
  - **what:** An 8px pill track (Mist) with an indigo fill to placed ÷ seats, turning red when full. Hidden from screen readers.
  - **where:** `seats/streams-view.tsx:172-178`.
  - **styles:** `seats/seats.css:40-42,50`.
  - **nearest:** none
  - **verdict:** new-part: `Meter` (value, max, full tone). Reports' Seats by class could use it.
  - **size:** S.
  - **risk:** None known.

- **id:** `hand-round-pencil`
  - **name:** Pencil button drawn by hand
  - **what:** A 34px borderless circle holding `Icon pen`: indigo, Whisper on hover, the focus ring. It has no tooltip.
  - **where:** `seats/stream-sheets.tsx:368-370`.
  - **styles:** `seats/seats.css:45-47` (`st-edit`).
  - **nearest:** `buttons` (RoundButton), `tooltips`
  - **verdict:** use-kit: `RoundButton icon="pen" size={36}` inside `Tooltip`.
  - **size:** S.
  - **risk:** Its aria-label "Change …" is used by specs.

- **id:** `ranked-waiting-list`
  - **name:** Waiting for a stream: ranked rows
  - **what:** Numbered rows: the rank, the child's name as a link with a quiet caption (class · priority since date), and a red underlined "Decline: …" link that goes full width on a phone.
  - **where:** `seats/streams-view.tsx:203-239`.
  - **styles:** `seats/seats.css:6-16` (`st-list`, `st-no`, `st-who`, `st-name`, `st-cap`, `st-decline`).
  - **nearest:** `list-row`
  - **verdict:** new-part: a ranked row (or `ListRow leading` with a number and a bad text link as `trailing`).
  - **size:** M.
  - **risk:** Decline link specs.

- **id:** `move-list`
  - **name:** Who moves where / streams coming up
  - **what:** A bordered list (16px corners) of rank · name · → destination, with "No seat yet" in red. Bring up uses a plain list of from ↑ to, a Takes tag, "0 seats" and an orange renamed note.
  - **where:** `seats/stream-sheets.tsx:602-618,804-818`.
  - **styles:** `seats/seats.css:59-65,72-80`. About 14 lines.
  - **nearest:** `list-row`
  - **verdict:** new-part: a move list built on `change-from-to`.
  - **size:** M.
  - **risk:** None known.

- **id:** `icon-recolour`
  - **name:** Kit icon repainted grey
  - **what:** `.st-bring > li > svg { color: quiet }` repaints the set 1 `up` icon in Slate Quiet. DESIGN: icons are indigo at rest.
  - **where:** `seats/stream-sheets.tsx:808`.
  - **styles:** `seats/seats.css:62`.
  - **nearest:** `icons`
  - **verdict:** kit-override: drop it, or add a quiet icon tone to the kit.
  - **size:** S.
  - **risk:** None known.

- **id:** `choice-legend-question`
  - **name:** Question above a ChoiceTiles group
  - **what:** `st-q` (Exo 800 italic 17px indigo) as the legend of "Who does it take?" and "Where do the girls go?".
  - **where:** `seats/stream-sheets.tsx:146,410,498`.
  - **styles:** `seats/seats.css:69`.
  - **nearest:** `guided-form` (QuestionTitle)
  - **verdict:** use-kit: `QuestionTitle` (left-aligned) as the legend, or `ChoiceTiles` drawing its legend in that style.
  - **size:** S.
  - **risk:** None known.

- **id:** `danger-section`
  - **name:** Delete section at a sheet's end
  - **what:** A Mist line above a small bad button "Delete this stream", or a quiet line saying why it can't be deleted.
  - **where:** `seats/stream-sheets.tsx:629-646`.
  - **styles:** `seats/seats.css:83-84` (`st-del`), and `st-out` at `:70-71` for the "has to move" part.
  - **nearest:** `sections-kv` (Section)
  - **verdict:** variant: `Section` without a title (the line only), or a `tone="bad"` section.
  - **size:** S.
  - **risk:** None known.

- **id:** `sheet-foot-wrapper`
  - **name:** Extra wrapper around a sheet's two foot buttons
  - **what:** The delete step wraps its "Yes, delete" and "Keep it" buttons in `div.st-confirm` (a column, 10px gap) inside the Sheet foot.
  - **where:** `seats/stream-sheets.tsx:379-386`.
  - **styles:** `seats/seats.css:85`.
  - **nearest:** `sheet`
  - **verdict:** kit-override: pass the two buttons straight to `foot`, as every other sheet does.
  - **size:** S.
  - **risk:** None known.

- **id:** `class-card-grid`
  - **name:** Class cards two across
  - **what:** A one-column grid, two columns from 900px, 14px gap, cards aligned to the top.
  - **where:** `seats/streams-view.tsx:315-326`.
  - **styles:** `seats/seats.css:28-29` (`st-grid`).
  - **nearest:** `cards-chips` (Bento)
  - **verdict:** use-kit: `Bento columns={2}`. The rows would become equal-height.
  - **size:** S.
  - **risk:** Equal-height rows change the look. The owner should approve.

### Discount requests (`app/staff/discounts/`)

- **id:** `caption-truncate`
  - **name:** ListRow caption cut to one line, with who asked after it
  - **what:** The note is cut with an ellipsis on one line; "· by … · waiting n days" follows it or wraps below.
  - **where:** `discounts/page.tsx:77-84,118-121`.
  - **styles:** `discounts/discounts.css:6-8` (`dr-cap`, `dr-why`, `dr-by`), `:10` (`dr-end`).
  - **nearest:** `list-row`
  - **verdict:** variant: `ListRow` gets `captionTruncate` and a `meta` caption part.
  - **size:** S.
  - **risk:** None known.

### Reports (`app/staff/reports/`)

- **id:** `count-tile`
  - **name:** Dashboard count tile
  - **what:** A card: its title, the period line ("All time · Enrollment year 2027"), the filter button on the right, a big Geist 600 30px number, a quiet "Counted by …" line, and a "Show all time for 2027" link while filtered. It has no icon and no trend. Error: a plain line.
  - **where:** `reports/_dashboard/panel.tsx:45-89`; `reports/_dashboard/dashboard.tsx:65-86`.
  - **styles:** `reports/reports.css:22-32` (`rp-panel`, `rp-count`, `rp-cap`, `rp-period`).
  - **nearest:** `stat-card` (StatCard: icon required, Exo 48.5px, `actions` slot)
  - **verdict:** variant: `StatCard` with an optional icon, `caption`, a `foot` link and an error state. Then the tile matches Home's.
  - **size:** M.
  - **risk:** `data-testid="*-count"` and `*-period`; the number's look changes (owner approval).

- **id:** `panel-filter-popover`
  - **name:** Panel filter popover (Period, Month, Year, Enrollment year)
  - **what:** The round Filter button (with its dot) opens a popover holding labelled `Select`s and, for Date or Week, the `Calendar`. Each choice applies at once.
  - **where:** `reports/_dashboard/panel-filter.tsx:134-180`; `reports/_dashboard/seats-year-filter.tsx:15-56`.
  - **styles:** `reports/reports.css:35-37,40` (`rp-filter`, `rp-pair`, `rp-grow`).
  - **nearest:** `filter-groups` (FilterGroupsMenu), `popover-list`
  - **verdict:** variant: `FilterGroupsMenu` with groups that hold a `Select` or the calendar, not only chips or rows.
  - **size:** M.
  - **risk:** `e2e/kit-parts.ts` `chooseOption` helpers; the URL keys per panel.

- **id:** `address-filter-state`
  - **name:** Filter shown at once, ahead of the page for it
  - **what:** The filter keeps its own "shown" state and a queue of pushed filter keys, so a second change made before the first page arrives builds on the first. A page nobody asked for (Back) takes over. The seats year filter has a simpler copy.
  - **where:** `reports/_dashboard/panel-filter.tsx:150-183`; `reports/_dashboard/seats-year-filter.tsx:18-32`.
  - **styles:** none.
  - **nearest:** none
  - **verdict:** behaviour: a kit `useAddressState`. The Interviews and Applicants chip filters (other areas) likely need the same.
  - **size:** M.
  - **risk:** Router timing; flaky e2e.

- **id:** `form-parts-wrappers`
  - **name:** `_form-parts` pass-through wrappers
  - **what:** `FilterButton` (RoundButton filter 40), `ChoiceList` and `MenuChoiceList` (Select, which adds the screen class `rp-grow`), `DayPicker` (Calendar), `TickBox` (Checkbox), `Disclosure` (plain), `DateField`. They add nothing but old prop names.
  - **where:** `app/staff/_form-parts/*.tsx`; used at `reports/_dashboard/panel-filter.tsx:10-12`, `seats-year-filter.tsx:7-8`, `roles/history.tsx:4`, `roles/new-role-form.tsx:9`, `roles/role-pane.tsx:10`.
  - **styles:** `reports/reports.css:40` leaks into `choice-list.tsx:52`.
  - **nearest:** `select`, `form-parts`, `buttons`
  - **verdict:** use-kit: import the kit parts directly and delete `_form-parts`.
  - **size:** S.
  - **risk:** `_form-parts/README.md` and the e2e helpers refer to it.

- **id:** `dashboard-grid`
  - **name:** Dashboard grid: tiles beside a tall table
  - **what:** The kit's bento rule redrawn by hand: two columns from 640px, a lone last tile spanning both; from 1024px, three columns, with the classes table in the third spanning three rows so it ends level with the last tile; Seats by class full width. DESIGN.md documents this exception.
  - **where:** `reports/_dashboard/dashboard.tsx:64-111`; `reports/loading.tsx:14-20`.
  - **styles:** `reports/reports.css:7-19`. About 13 lines.
  - **nearest:** `cards-chips` (Bento)
  - **verdict:** layout-part: `Bento` gets an `aside` slot (a tall column beside the tiles).
  - **size:** M.
  - **risk:** The `:nth-child(… of .rp-tile)` selector; the skeleton reuses these classes.

- **id:** `table-wrap-override`
  - **name:** End-aligned table cells allowed to wrap
  - **what:** The screen sets `white-space: normal` on `.kit-tbl td[data-align="end"]`, because counts, unlike money, may wrap on a phone.
  - **where:** `reports/_dashboard/leads-by-class.tsx`, `reports/_dashboard/seats-by-class.tsx:91-141`.
  - **styles:** `reports/reports.css:38-39`.
  - **nearest:** `table`
  - **verdict:** kit-override: a `TableColumn` `wrap` flag (or `numeric` set apart from `money`).
  - **size:** S.
  - **risk:** None known.

- **id:** `table-group-rows`
  - **name:** Table with class heading rows and subtotal rows
  - **what:** Seats by class mixes three row kinds: a bold class heading row, stream rows, and a bold "FORM 1 total" row with a "n waiting" Tag. A class without streams gets a quiet "Seats not set" and a "–" with sr-only words. The kit `Table` has a single `total`.
  - **where:** `reports/_dashboard/seats-by-class.tsx:65-141`.
  - **styles:** none beyond `rp-quiet`.
  - **nearest:** `table`
  - **verdict:** variant: `Table` gets group heading rows and subtotal rows.
  - **size:** M.
  - **risk:** Reports specs read the cells.

- **id:** `listrow-trailing-count`
  - **name:** ListRow with a big number at its end
  - **what:** Sibling follow-up rows end with an Exo 800 italic 20px indigo count, using the raw `kit-num` class.
  - **where:** `reports/sibling-follow-up.tsx:121-128`.
  - **styles:** `reports/reports.css:43-45` (`rp-sib`, `rp-sib-n`).
  - **nearest:** `list-row`
  - **verdict:** variant: `ListRow` gets `count` (trailing number).
  - **size:** S.
  - **risk:** None known.

### Staff and roles (`app/staff/roles/`)

- **id:** `rail-list-strip`
  - **name:** Role rail: a side list that becomes a strip on a phone
  - **what:** A filling card holding a "Roles" heading and current-able `ListRow` links (with Retired and count Tags), and New role at its foot. Under 768px the list turns into a sideways-scrolling strip: no lines, tighter row padding, titles on one line. Screen CSS changes the card body padding and the kit-row look.
  - **where:** `roles/role-rail.tsx:8-56`; `roles/page.tsx:62`.
  - **styles:** `roles/roles.css:5-30` (overrides `.kit-card-body`, `.kit-sec-title`, `.kit-row`, `.kit-row-title`). About 20 lines.
  - **nearest:** `list-row`, `save-bar` (Card fill), `shell` (sidebar)
  - **verdict:** new-part: a `RailList` (vertical list, strip on a phone).
  - **size:** M.
  - **risk:** Card fill height and `data-stage-fill`; the ScrollBar inside the card.

- **id:** `leave-guard`
  - **name:** Ask before leaving unsaved changes
  - **what:** While changes wait it catches clicks on same-origin links (capture phase), `beforeunload` and Back (by pushing a copy of the history entry). It opens a centre sheet: Save changes, Leave without saving, Keep editing. Another part of the page can ask first through a module-level guard (`askBeforeLeaving`). DESIGN.md (Cards, Filling card) says "The page asks before it is left with changes", but only this screen does it.
  - **where:** `roles/role-pane.tsx:49-56,173-231,492-514`; `roles/leave-guard.ts:1-19`; `roles/new-role-form.tsx:46`.
  - **styles:** none.
  - **nearest:** `save-bar`
  - **verdict:** behaviour: a kit `useLeaveGuard(dirty)` with its sheet, shipped next to `SaveBar`.
  - **size:** L. History manipulation and router.replace edge cases.
  - **risk:** Browser history; the top bar search changes the address without a link click; e2e back and forward specs.

- **id:** `card-scroll-top`
  - **name:** Scroll a filling card back to its top
  - **what:** After a save, the pane finds `.kit-card-body` through `closest()` and sets `scrollTop = 0`, so the outcome note is in view.
  - **where:** `roles/role-pane.tsx:85,168-169,256`.
  - **styles:** `roles/roles.css:34` (`ro-top`).
  - **nearest:** `save-bar` (Card fill)
  - **verdict:** behaviour: `Card fill` exposes a `scrollToTop` (ref or handle).
  - **size:** S.
  - **risk:** It depends on a kit-internal class.

- **id:** `tick-list-changes`
  - **name:** Permission tick list with Added and Removed tags
  - **what:** A two-column (from 640px) list of `Checkbox`es, each named by its own `<label>`. Unticked labels turn quiet. A green Added or red Removed Tag shows while a box differs from what's saved, and a "Needs …" quiet line explains tied permissions. The read-only view is a plain list in the same grid.
  - **where:** `roles/role-pane.tsx:327-416,365-377`.
  - **styles:** `roles/roles.css:47-56` (`ro-ticks`, `ro-tick-text`, `ro-tick-line`, `ro-note`, `ro-plain`).
  - **nearest:** `form-parts` (Checkbox), `chips` (Tag)
  - **verdict:** new-part: `TickList` (options, saved state, changed tags, hint per option). DESIGN.md names the Added and Removed tags.
  - **size:** M.
  - **risk:** Specs use `getByLabel` on each permission.

- **id:** `person-row`
  - **name:** Person in a role: name, email, status and actions
  - **what:** Name (with "(you)", quiet when deactivated), email, a status Tag, a wrapping set of small ghost actions (Move to…, Deactivate or Reactivate, Resend invite, Send reset link, Correct name), and the reasons a button is off listed under them.
  - **where:** `roles/role-pane.tsx:519-671`.
  - **styles:** `roles/roles.css:59-68` (`ro-people`, `ro-person*`, `ro-reasons`).
  - **nearest:** `list-row`, `avatars`
  - **verdict:** new-part: a person row (`ListRow` with an actions slot, an avatar and a blocked-reason line).
  - **size:** M.
  - **risk:** The search anchor id on each `li`; aria-describedby to the reasons.

- **id:** `fieldset-disabled-dim`
  - **name:** Disabled form dimmed by the screen
  - **what:** `.ro-form fieldset:disabled { opacity: 0.7 }` dims the kit fields and button while an invite is blocked or pending.
  - **where:** `roles/role-pane.tsx:701`.
  - **styles:** `roles/roles.css:72-78`.
  - **nearest:** `fields`, `buttons`
  - **verdict:** kit-override: the kit's own disabled look should carry this.
  - **size:** S.
  - **risk:** None known.

- **id:** `history-timeline`
  - **name:** Staff and roles history list
  - **what:** A dated list, newest first: bold actor, a summary, the time (its own line on a phone), and field changes under it. It sits in a plain Disclosure. The README lists "a hand-made list of dated entries" under "Not".
  - **where:** `roles/history.tsx:16-49`.
  - **styles:** `roles/roles.css:81-88,93-95`.
  - **nearest:** `timeline`
  - **verdict:** use-kit: `Timeline` (with `change-from-to` for the field lines).
  - **size:** S.
  - **risk:** History specs.

### Audit (`app/staff/audit/`, `app/staff/_audit-words/`)

- **id:** `audit-filter-row`
  - **name:** Audit filter row: From, To, Who, Area, Record, Apply, reset
  - **what:** A GET form above the table card with labels above the boxes: two `DateField`s, two `Select`s, a compact `Field`, an orange Apply and a round reset. On a phone it wraps to half and full widths and Apply stretches.
  - **where:** `audit/audit-filters.tsx:12-84`; `audit/loading.tsx:4-23`.
  - **styles:** `audit/audit.css:9-24` (overrides `.au-actions > .kit-btn { flex: 1 }`).
  - **nearest:** `list-toolbar`, `date-choice`, `search-field`
  - **verdict:** variant: the list toolbar gets a date range (From–To `DateChoice`) and a submit mode for server-filtered lists.
  - **size:** M.
  - **risk:** The no-JS GET form and URL params; the reset nonce re-keys the fields.

- **id:** `table-phone-stack`
  - **name:** Table rows as two short lines on a phone
  - **what:** Under 640px the screen hides `thead`, turns each `tr.kit-tr-open` into a grid ("Event, Date" over "Record, Actor"), reorders cells by `:nth-child`, and removes cell padding and borders. It also sets the row header's `th` to weight 400 and the table wrapper's margin.
  - **where:** `audit/audit-table.tsx:46-57`.
  - **styles:** `audit/audit.css:27,34-56`. About 25 lines, all on kit classes.
  - **nearest:** `table`
  - **verdict:** kit-override: `Table` should get a `phone="stack"` layout (areas per column).
  - **size:** M.
  - **risk:** Any change to the kit Table's markup breaks this silently; `e2e/kit.spec.ts` selects `kit-tr-open`.

- **id:** `table-foot`
  - **name:** Entry count and pages under the table
  - **what:** "142 entries" on the left, `Pagination` on the right, over a Mist line.
  - **where:** `audit/page.tsx:59-70`.
  - **styles:** `audit/audit.css:59-68` (`au-foot`, `au-total`).
  - **nearest:** `list-foot` (ListFoot)
  - **verdict:** use-kit: `ListFoot summary pagination`.
  - **size:** S.
  - **risk:** None known.

- **id:** `pageheader-margin`
  - **name:** PageHeader bottom margin removed
  - **what:** `.au-page > .kit-ph { margin-bottom: 0 }`, so the page's flex gap spaces it.
  - **where:** `audit/page.tsx:37`.
  - **styles:** `audit/audit.css:5-6`.
  - **nearest:** `page-header`
  - **verdict:** kit-override: PageHeader's own spacing.
  - **size:** S.
  - **risk:** None known.

## Files read

Every `.tsx` and `.css` in the area, in full:

- `app/staff/agents/`: `access-banner.tsx`, `agent-fields.tsx`, `agent-invite.tsx`, `agent-status-actions.tsx`, `agents-table.tsx`, `agents.css`, `approve-agent.tsx`, `claim-queue.tsx`, `create-agent.tsx`, `discount-fields.tsx`, `discount-sheet.tsx`, `fee-impact.tsx`, `import/agent-import.tsx`, `import/loading.tsx`, `import/page.tsx`, `invite-batch-report.tsx`, `invite-batch.tsx`, `loading.tsx`, `page.tsx`, `recreate-agent.tsx`, `remove-sign-in.tsx`, `standard-discount-sheet.tsx`.
- `app/staff/promo-codes/`: `loading.tsx`, `page.tsx`, `promo-codes.tsx`, `promo-sheet.tsx`, `share-view.tsx`.
- `app/staff/group-links/`: `link-form.tsx`, `loading.tsx`, `page.tsx`.
- `app/staff/fees/`: `academic-year-editor.tsx`, `academic-year-view.tsx`, `fees.css`, `field-label.tsx`, `loading.tsx`, `page.tsx`, `schedule-editor.tsx`, `schedule-view.tsx`, `[year]/loading.tsx`, `[year]/page.tsx`.
- `app/staff/seats/`: `loading.tsx`, `page.tsx`, `seats.css`, `stream-sheets.tsx`, `streams-view.tsx`.
- `app/staff/discounts/`: `discounts.css`, `loading.tsx`, `page.tsx`, `review-discount.tsx`, `review-sibling.tsx`.
- `app/staff/reports/`: `loading.tsx`, `page.tsx`, `reports.css`, `sibling-follow-up.tsx`, `_dashboard/dashboard.tsx`, `_dashboard/leads-by-class.tsx`, `_dashboard/panel-filter.tsx`, `_dashboard/panel.tsx`, `_dashboard/seats-by-class.tsx`, `_dashboard/seats-year-filter.tsx`.
- `app/staff/roles/`: `history.tsx`, `loading.tsx`, `new-role-form.tsx`, `page.tsx`, `role-pane.tsx`, `role-rail.tsx`, `roles.css`, plus `leave-guard.ts` (for the guard behaviour).
- `app/staff/audit/`: `audit-filters.tsx`, `audit-table.tsx`, `audit.css`, `loading.tsx`, `page.tsx`.
- `app/staff/_audit-words/`: it has no `.tsx` or `.css` (only `describe.ts`, `format.ts`, `index.ts`, `schema.ts`). I scanned `format.ts` for display helpers.
- Outside the area, for comparison: `app/staff/_form-parts/*` (all seven files, used by Reports and Roles); the kit's `index.ts`, `README.md`, `card.tsx`, `field.tsx`, `list-row.tsx`, `states.tsx`, `table.tsx`, `details.tsx`, `chips.tsx`, `save-bar.tsx`, `stat-card.tsx`, `button.tsx` (TextLink, RoundButton), `list-tools.tsx` (exports, StickyTools, ListFoot), `choices.tsx`, the parts of `kit.css` named above; `components/guided-form/index.ts` and `controls.tsx` (QuestionTitle); `lib/design-site/catalog.ts` (ids and titles); `DESIGN.md` Layout and Components.
- Not read in full: the area's `.ts` files (actions, outcome and message words, `search-params.ts`, `stream-rules.ts`, `draft.ts`, `view.ts`, `filters.ts`, `format.ts`, `years.ts`). They hold data, words and server actions, which the brief leaves out. The `app/design/_kit/*.tsx` demo cards were not opened; the catalogue entries were enough to place each part.
- Dead CSS found: `seats/seats.css:56` (`st-label`), `agents/agents.css:72-73` (`ag-legend`, `ag-fieldset`). No `.tsx` uses them.

## Cross-area notes

- `labelled-field`, `text-link-href`, `card-head-actions`, `row-list-lines`, `two-line-cell` and `button-pending-by-hand` are almost certainly repeated in Applicants, the lead record, Interviews, Check-in and the agents' own site (`app/(agents)`). `kit-link` is used raw in `app/(agents)/home/page.tsx`, `app/(agents)/students/page.tsx`, `app/staff/applicants/applicants-list.tsx` and `app/staff/re-applications/[id]/page.tsx`.
- `eat-date-format` (23 files app-wide) and `money-phone-format` (14 `tzs` copies, including `app/apply/questions.tsx`, `check-in/new/model.ts`, `applicants/[id]/*`; `displayPhone` again in `re-applications/format.ts`).
- `open-from-address` and `scroll-to-anchor` serve the top bar search, so every list the search opens (Interviews, Applicants, Staff and roles, Fees, Seats) depends on them.
- `address-filter-state` likely matches the Interviews and Applicants chip filters (`StickyTools`, `FilterGroupsMenu`).
- `csv-download` and `import-review-row` likely repeat in the student import (`app/staff/register` or Applicants import).
- `sheet-steps-focus` and `confirm-sheet`: the lead record's sibling review sheet (`applicants/[id]/sibling-group`) is reused here by `discounts/review-sibling.tsx`.
- `discounts/review-discount.tsx:143` borrows `lr-form` from `app/staff/applicants/[id]/lead.css:74`, a cross-screen CSS dependency.
- `reports/_dashboard/seats-by-class.tsx` imports `TakesTag` from the Seats screen. Once `Tag` has the boys and girls tones, that import goes.
- `_form-parts` serves Reports, Roles and Audit only (per its README), so it can go once those three import the kit directly.
- `leave-guard` will be needed by any other "change many, save once" screen that adopts `SaveBar`.

```json
[
  {"id":"labelled-field","name":"Field with its label above, hint and error under","verdict":"new-part","nearest":"fields","size":"M","screens":["Marketing Agents","Import agents","Promo codes","WhatsApp groups","Fee schedule","Seats","Staff and roles","Audit","Reports"],"files":["app/staff/agents/agent-fields.tsx","app/staff/agents/agent-invite.tsx","app/staff/agents/agent-status-actions.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/discount-fields.tsx","app/staff/agents/recreate-agent.tsx","app/staff/agents/page.tsx","app/staff/promo-codes/promo-sheet.tsx","app/staff/group-links/link-form.tsx","app/staff/group-links/page.tsx","app/staff/fees/field-label.tsx","app/staff/fees/schedule-editor.tsx","app/staff/fees/academic-year-editor.tsx","app/staff/fees/page.tsx","app/staff/seats/stream-sheets.tsx","app/staff/roles/new-role-form.tsx","app/staff/roles/role-pane.tsx","app/staff/audit/audit-filters.tsx","app/staff/reports/_dashboard/panel-filter.tsx","app/staff/agents/agents.css","app/staff/fees/fees.css","app/staff/seats/seats.css","app/staff/roles/roles.css","app/staff/reports/reports.css","app/staff/audit/audit.css"]},
  {"id":"text-link-href","name":"Text link that is a real link (current, quiet, bad)","verdict":"variant","nearest":"buttons","size":"S","screens":["Marketing Agents","Import agents","WhatsApp groups","Reports","Discount requests","Seats","Fee schedule"],"files":["app/staff/agents/page.tsx","app/staff/agents/import/page.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/create-agent.tsx","app/staff/agents/invite-batch-report.tsx","app/staff/agents/agents-table.tsx","app/staff/agents/discount-fields.tsx","app/staff/agents/fee-impact.tsx","app/staff/group-links/page.tsx","app/staff/reports/_dashboard/panel.tsx","app/staff/reports/_dashboard/seats-by-class.tsx","app/staff/discounts/review-discount.tsx","app/staff/seats/streams-view.tsx","app/staff/fees/[year]/page.tsx","app/staff/agents/agents.css","app/staff/reports/reports.css","app/staff/discounts/discounts.css","app/staff/seats/seats.css"]},
  {"id":"back-link-trail","name":"Way back link above the page title","verdict":"use-kit","nearest":"page-header","size":"S","screens":["Import agents","Fee schedule year"],"files":["app/staff/agents/import/page.tsx","app/staff/fees/[year]/page.tsx","app/staff/agents/agents.css","app/staff/fees/fees.css"]},
  {"id":"card-head-actions","name":"Card header with actions on the right","verdict":"variant","nearest":"cards-chips","size":"M","screens":["Seats","WhatsApp groups","Staff and roles","Reports"],"files":["app/staff/seats/streams-view.tsx","app/staff/group-links/page.tsx","app/staff/roles/role-pane.tsx","app/staff/reports/_dashboard/panel.tsx","app/staff/reports/_dashboard/seats-by-class.tsx","app/staff/seats/seats.css","app/staff/roles/roles.css","app/staff/reports/reports.css"]},
  {"id":"section-heading-raw","name":"Section heading and fieldset legend in the section style","verdict":"variant","nearest":"sections-kv","size":"S","screens":["Reports","Staff and roles","Seats","Fee schedule"],"files":["app/staff/reports/_dashboard/dashboard.tsx","app/staff/roles/role-rail.tsx","app/staff/roles/role-pane.tsx","app/staff/seats/stream-sheets.tsx","app/staff/fees/schedule-editor.tsx","app/staff/fees/fees.css","app/staff/roles/roles.css","app/staff/reports/reports.css"]},
  {"id":"button-pending-by-hand","name":"Pending button drawn with disabled and a label swap","verdict":"use-kit","nearest":"button-states","size":"S","screens":["Marketing Agents","Fee schedule","Seats","Staff and roles"],"files":["app/staff/agents/agent-invite.tsx","app/staff/agents/agent-status-actions.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/create-agent.tsx","app/staff/agents/invite-batch.tsx","app/staff/agents/approve-agent.tsx","app/staff/agents/recreate-agent.tsx","app/staff/fees/academic-year-editor.tsx","app/staff/fees/schedule-editor.tsx","app/staff/seats/stream-sheets.tsx","app/staff/roles/role-pane.tsx","app/staff/roles/new-role-form.tsx"]},
  {"id":"inline-loading-line","name":"One-line Finding… loading text in a sheet","verdict":"variant","nearest":"loading-state","size":"S","screens":["Marketing Agents","Promo codes"],"files":["app/staff/agents/discount-fields.tsx","app/staff/agents/fee-impact.tsx","app/staff/agents/remove-sign-in.tsx","app/staff/agents/recreate-agent.tsx"]},
  {"id":"load-error-line","name":"Could not be loaded as a red paragraph","verdict":"use-kit","nearest":"note","size":"S","screens":["WhatsApp groups","Reports","Staff and roles"],"files":["app/staff/group-links/page.tsx","app/staff/reports/_dashboard/dashboard.tsx","app/staff/reports/_dashboard/seats-by-class.tsx","app/staff/roles/history.tsx","app/staff/reports/reports.css","app/staff/roles/roles.css"]},
  {"id":"row-list-lines","name":"A list of ListRows inside ul/ol","verdict":"variant","nearest":"list-row","size":"S","screens":["Discount requests","Fee schedule","Staff and roles","Reports"],"files":["app/staff/discounts/page.tsx","app/staff/fees/page.tsx","app/staff/roles/role-rail.tsx","app/staff/reports/sibling-follow-up.tsx","app/staff/discounts/discounts.css","app/staff/fees/fees.css","app/staff/roles/roles.css","app/staff/reports/reports.css"]},
  {"id":"two-line-cell","name":"Table cell with a main line and a quiet line","verdict":"variant","nearest":"table","size":"S","screens":["Marketing Agents","Promo codes","Fee schedule","Audit"],"files":["app/staff/agents/agents-table.tsx","app/staff/agents/agent-invite.tsx","app/staff/promo-codes/promo-codes.tsx","app/staff/fees/schedule-view.tsx","app/staff/audit/audit-table.tsx","app/staff/agents/agents.css","app/staff/fees/fees.css","app/staff/audit/audit.css"]},
  {"id":"eat-date-format","name":"Date and time in East Africa Time","verdict":"behaviour","nearest":"form-parts","size":"S","screens":["Marketing Agents","Import agents","WhatsApp groups","Staff and roles","Audit"],"files":["app/staff/agents/page.tsx","app/staff/agents/access-banner.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/import/page.tsx","app/staff/agents/remove-sign-in.tsx","app/staff/group-links/page.tsx","app/staff/roles/history.tsx","app/staff/_audit-words/format.ts"]},
  {"id":"money-phone-format","name":"TZS amount and +255 phone display helpers","verdict":"behaviour","nearest":"none","size":"S","screens":["Marketing Agents","Promo codes","Fee schedule","Audit"],"files":["app/staff/agents/discount-outcome.ts","app/staff/agents/fee-impact.tsx","app/staff/fees/format.ts","app/staff/_audit-words/format.ts","app/staff/agents/page.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/create-agent.tsx"]},
  {"id":"keep-in-view-on-focus","name":"Keep the focused field in view","verdict":"use-kit","nearest":"guided-form","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/agent-fields.tsx","app/staff/agents/agent-status-actions.tsx","app/staff/agents/recreate-agent.tsx"]},
  {"id":"latest-answer-lookup","name":"Debounced lookup that keeps only the latest answer","verdict":"behaviour","nearest":"none","size":"M","screens":["Marketing Agents","Promo codes","Staff and roles"],"files":["app/staff/agents/discount-fields.tsx","app/staff/promo-codes/promo-sheet.tsx","app/staff/agents/create-agent.tsx","app/staff/roles/role-pane.tsx"]},
  {"id":"optimistic-saves","name":"Optimistic row value that goes back on refusal","verdict":"behaviour","nearest":"none","size":"S","screens":["Marketing Agents","Promo codes"],"files":["app/staff/agents/discount-sheet.tsx","app/staff/promo-codes/promo-codes.tsx"]},
  {"id":"sheet-steps-focus","name":"One sheet that steps between views, focus to the title","verdict":"behaviour","nearest":"sheet","size":"M","screens":["Marketing Agents","Promo codes","Discount requests","Seats"],"files":["app/staff/agents/create-agent.tsx","app/staff/agents/recreate-agent.tsx","app/staff/promo-codes/share-view.tsx","app/staff/promo-codes/promo-sheet.tsx","app/staff/discounts/review-discount.tsx","app/staff/seats/stream-sheets.tsx"]},
  {"id":"confirm-sheet","name":"Confirmation sheet with no body","verdict":"variant","nearest":"sheet","size":"S","screens":["Marketing Agents","Staff and roles"],"files":["app/staff/agents/approve-agent.tsx","app/staff/roles/role-pane.tsx"]},
  {"id":"action-menu","name":"Menu of actions in a popover","verdict":"new-part","nearest":"popover","size":"M","screens":["Marketing Agents","Staff and roles"],"files":["app/staff/agents/remove-sign-in.tsx","app/staff/roles/role-pane.tsx","app/staff/roles/roles.css"]},
  {"id":"note-title-lines","name":"Note with a bold first line and lines under it","verdict":"variant","nearest":"note","size":"S","screens":["Marketing Agents","Import agents","Staff and roles","Seats"],"files":["app/staff/agents/access-banner.tsx","app/staff/agents/import/agent-import.tsx","app/staff/roles/role-pane.tsx","app/staff/seats/streams-view.tsx","app/staff/agents/agents.css","app/staff/roles/roles.css"]},
  {"id":"change-from-to","name":"Was → now change value","verdict":"new-part","nearest":"sections-kv","size":"S","screens":["Audit","Staff and roles","Import agents","Marketing Agents","Seats"],"files":["app/staff/audit/audit-table.tsx","app/staff/roles/history.tsx","app/staff/agents/import/agent-import.tsx","app/staff/agents/fee-impact.tsx","app/staff/agents/discount-fields.tsx","app/staff/seats/stream-sheets.tsx","app/staff/audit/audit.css","app/staff/roles/roles.css","app/staff/seats/seats.css"]},
  {"id":"year-picker-field","name":"Year typed in a box with Open year","verdict":"use-kit","nearest":"year-chip","size":"S","screens":["WhatsApp groups","Fee schedule"],"files":["app/staff/group-links/page.tsx","app/staff/fees/page.tsx","app/staff/agents/agents.css","app/staff/fees/fees.css"]},
  {"id":"skeleton-page-stack","name":"Loading page stack","verdict":"layout-part","nearest":"skeleton","size":"S","screens":["Marketing Agents","Import agents","Promo codes","WhatsApp groups","Fee schedule","Seats","Discount requests","Staff and roles"],"files":["app/staff/agents/loading.tsx","app/staff/agents/import/loading.tsx","app/staff/promo-codes/loading.tsx","app/staff/group-links/loading.tsx","app/staff/fees/loading.tsx","app/staff/fees/[year]/loading.tsx","app/staff/seats/loading.tsx","app/staff/discounts/loading.tsx","app/staff/roles/loading.tsx"]},
  {"id":"card-body-stack","name":"Body stack under a card's title","verdict":"layout-part","nearest":"cards-chips","size":"S","screens":["Import agents","Marketing Agents","WhatsApp groups","Fee schedule"],"files":["app/staff/agents/import/agent-import.tsx","app/staff/agents/import/page.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/invite-batch-report.tsx","app/staff/group-links/page.tsx","app/staff/fees/schedule-view.tsx","app/staff/fees/[year]/page.tsx","app/staff/fees/page.tsx","app/staff/agents/agents.css","app/staff/fees/fees.css"]},
  {"id":"action-error-line","name":"Red line under a row action","verdict":"use-kit","nearest":"toast","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/approve-agent.tsx","app/staff/agents/agent-invite.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/agents.css"]},
  {"id":"agents-search-form","name":"Agents search: labelled box with a Search button","verdict":"use-kit","nearest":"search-field","size":"M","screens":["Marketing Agents"],"files":["app/staff/agents/page.tsx","app/staff/agents/agents.css"]},
  {"id":"hand-pagination","name":"Previous · Page n of m · Next","verdict":"use-kit","nearest":"list-foot","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/page.tsx","app/staff/agents/agents.css"]},
  {"id":"result-count-line","name":"Count line above the list","verdict":"use-kit","nearest":"list-foot","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/page.tsx"]},
  {"id":"setting-line-card","name":"Standard discount setting line","verdict":"use-kit","nearest":"list-row","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/standard-discount-sheet.tsx","app/staff/agents/agents.css"]},
  {"id":"cell-button","name":"Quiet button in a table cell","verdict":"new-part","nearest":"buttons","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/discount-sheet.tsx","app/staff/agents/agents.css"]},
  {"id":"code-text","name":"Code shown in monospace capitals","verdict":"variant","nearest":"code-chip","size":"S","screens":["Marketing Agents","Import agents","Promo codes"],"files":["app/staff/agents/agents-table.tsx","app/staff/agents/approve-agent.tsx","app/staff/agents/claim-queue.tsx","app/staff/agents/create-agent.tsx","app/staff/agents/discount-sheet.tsx","app/staff/agents/agent-fields.tsx","app/staff/agents/import/agent-import.tsx","app/staff/promo-codes/promo-codes.tsx","app/staff/promo-codes/promo-sheet.tsx","app/staff/agents/agents.css"]},
  {"id":"compact-family-list","name":"Scrolling list of families a change moves","verdict":"new-part","nearest":"list-row","size":"S","screens":["Marketing Agents","Promo codes"],"files":["app/staff/agents/discount-fields.tsx","app/staff/agents/fee-impact.tsx","app/staff/agents/agents.css"]},
  {"id":"read-aloud-box","name":"Read this to each family box","verdict":"new-part","nearest":"message-box","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/fee-impact.tsx","app/staff/agents/discount-fields.tsx","app/staff/agents/agents.css"]},
  {"id":"disclosure-body-padding","name":"Padding added inside a boxed Disclosure","verdict":"kit-override","nearest":"form-parts","size":"S","screens":["Marketing Agents","Promo codes"],"files":["app/staff/agents/discount-fields.tsx","app/staff/promo-codes/promo-sheet.tsx","app/staff/agents/agents.css"]},
  {"id":"money-field","name":"Amount field with TZS inside and right-aligned figures","verdict":"variant","nearest":"fields","size":"S","screens":["Marketing Agents","Promo codes","Fee schedule"],"files":["app/staff/agents/discount-fields.tsx","app/staff/agents/discount-sheet.tsx","app/staff/agents/standard-discount-sheet.tsx","app/staff/promo-codes/promo-sheet.tsx","app/staff/fees/schedule-editor.tsx","app/staff/fees/page.tsx","app/staff/agents/agents.css","app/staff/fees/fees.css"]},
  {"id":"claim-attempt-box","name":"Claim card and its attempt boxes","verdict":"new-part","nearest":"cards-chips","size":"M","screens":["Marketing Agents"],"files":["app/staff/agents/claim-queue.tsx","app/staff/agents/agents.css"]},
  {"id":"import-review-row","name":"Import check row card","verdict":"new-part","nearest":"cards-chips","size":"M","screens":["Import agents"],"files":["app/staff/agents/import/agent-import.tsx","app/staff/agents/agents.css"]},
  {"id":"sticky-card-foot","name":"Sticky foot at the bottom of an ordinary card","verdict":"variant","nearest":"save-bar","size":"S","screens":["Import agents"],"files":["app/staff/agents/import/agent-import.tsx","app/staff/agents/agents.css"]},
  {"id":"csv-download","name":"Download a CSV built in the browser","verdict":"behaviour","nearest":"form-parts","size":"S","screens":["Import agents"],"files":["app/staff/agents/import/agent-import.tsx"]},
  {"id":"finished-focus-title","name":"Finished card's title takes focus","verdict":"variant","nearest":"task-finished","size":"S","screens":["Import agents"],"files":["app/staff/agents/import/agent-import.tsx","app/staff/agents/agents.css"]},
  {"id":"earlier-imports-list","name":"Earlier imports list","verdict":"use-kit","nearest":"link-rows","size":"S","screens":["Import agents"],"files":["app/staff/agents/import/page.tsx","app/staff/agents/agents.css"]},
  {"id":"filter-pill-counts","name":"Filter pill with a tabular count","verdict":"variant","nearest":"filter-table","size":"S","screens":["Marketing Agents","Import agents"],"files":["app/staff/agents/page.tsx","app/staff/agents/import/agent-import.tsx","app/staff/agents/agents.css"]},
  {"id":"filterpills-margin-override","name":"FilterPills bottom margin removed","verdict":"kit-override","nearest":"filter-table","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/page.tsx","app/staff/agents/agents.css"]},
  {"id":"link-sentence-current","name":"Invite batch counts as a sentence of links","verdict":"use-kit","nearest":"filter-table","size":"S","screens":["Marketing Agents"],"files":["app/staff/agents/invite-batch-report.tsx","app/staff/agents/agents.css"]},
  {"id":"open-from-address","name":"Open a record's sheet from ?open=<id>","verdict":"behaviour","nearest":"search-results","size":"M","screens":["Promo codes"],"files":["app/staff/promo-codes/promo-codes.tsx"]},
  {"id":"chipbuttons-align","name":"ChipButtons left-aligned","verdict":"kit-override","nearest":"chip-buttons","size":"S","screens":["Promo codes"],"files":["app/staff/promo-codes/share-view.tsx","app/staff/agents/agents.css"]},
  {"id":"inline-confirm","name":"Confirm that opens in place under a dashed line","verdict":"variant","nearest":"side-sheet","size":"M","screens":["Promo codes","Seats"],"files":["app/staff/promo-codes/promo-sheet.tsx","app/staff/seats/stream-sheets.tsx","app/staff/agents/agents.css"]},
  {"id":"code-entry-field","name":"Promo code box with a live free/taken line","verdict":"variant","nearest":"names-codes","size":"S","screens":["Promo codes"],"files":["app/staff/promo-codes/promo-sheet.tsx"]},
  {"id":"saved-link-block","name":"Saved group link with who set it","verdict":"use-kit","nearest":"code-block","size":"S","screens":["WhatsApp groups"],"files":["app/staff/group-links/page.tsx"]},
  {"id":"year-links-nav","name":"Saved years as a row of links","verdict":"use-kit","nearest":"tabs","size":"S","screens":["WhatsApp groups"],"files":["app/staff/group-links/page.tsx","app/staff/agents/agents.css"]},
  {"id":"saved-status-line","name":"Saved status line beside the button","verdict":"use-kit","nearest":"toast","size":"S","screens":["WhatsApp groups","Fee schedule"],"files":["app/staff/group-links/link-form.tsx","app/staff/fees/academic-year-editor.tsx","app/staff/fees/schedule-editor.tsx","app/staff/fees/fees.css"]},
  {"id":"read-edit-toggle","name":"Read-only view with Edit, swapping to a form in place","verdict":"new-part","nearest":"side-sheet","size":"M","screens":["Fee schedule"],"files":["app/staff/fees/schedule-editor.tsx","app/staff/fees/academic-year-editor.tsx","app/staff/fees/fees.css"]},
  {"id":"scroll-to-anchor","name":"Scroll to the record a search opened","verdict":"behaviour","nearest":"shell","size":"S","screens":["Fee schedule","Seats","Staff and roles"],"files":["app/staff/fees/[year]/page.tsx","app/staff/seats/page.tsx","app/staff/roles/page.tsx","app/staff/fees/schedule-view.tsx","app/staff/seats/streams-view.tsx","app/staff/roles/role-pane.tsx"]},
  {"id":"takes-tag","name":"Boys and Girls stream tag","verdict":"kit-override","nearest":"chips","size":"S","screens":["Seats","Reports"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/streams-view.tsx","app/staff/reports/_dashboard/seats-by-class.tsx","app/staff/seats/seats.css"]},
  {"id":"note-with-action","name":"Note with a button at its end","verdict":"variant","nearest":"note","size":"S","screens":["Seats"],"files":["app/staff/seats/streams-view.tsx","app/staff/seats/seats.css"]},
  {"id":"stream-capacity-row","name":"Stream row with position, name, meter and free count","verdict":"new-part","nearest":"list-row","size":"M","screens":["Seats"],"files":["app/staff/seats/streams-view.tsx","app/staff/seats/seats.css"]},
  {"id":"capacity-meter","name":"Capacity meter","verdict":"new-part","nearest":"none","size":"S","screens":["Seats"],"files":["app/staff/seats/streams-view.tsx","app/staff/seats/seats.css"]},
  {"id":"hand-round-pencil","name":"Pencil button drawn by hand","verdict":"use-kit","nearest":"buttons","size":"S","screens":["Seats"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/seats.css"]},
  {"id":"ranked-waiting-list","name":"Waiting for a stream: ranked rows","verdict":"new-part","nearest":"list-row","size":"M","screens":["Seats"],"files":["app/staff/seats/streams-view.tsx","app/staff/seats/seats.css"]},
  {"id":"move-list","name":"Who moves where / streams coming up","verdict":"new-part","nearest":"list-row","size":"M","screens":["Seats"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/seats.css"]},
  {"id":"icon-recolour","name":"Kit icon repainted grey","verdict":"kit-override","nearest":"icons","size":"S","screens":["Seats"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/seats.css"]},
  {"id":"choice-legend-question","name":"Question above a ChoiceTiles group","verdict":"use-kit","nearest":"guided-form","size":"S","screens":["Seats"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/seats.css"]},
  {"id":"danger-section","name":"Delete section at a sheet's end","verdict":"variant","nearest":"sections-kv","size":"S","screens":["Seats"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/seats.css"]},
  {"id":"sheet-foot-wrapper","name":"Extra wrapper around a sheet's foot buttons","verdict":"kit-override","nearest":"sheet","size":"S","screens":["Seats"],"files":["app/staff/seats/stream-sheets.tsx","app/staff/seats/seats.css"]},
  {"id":"class-card-grid","name":"Class cards two across","verdict":"use-kit","nearest":"cards-chips","size":"S","screens":["Seats"],"files":["app/staff/seats/streams-view.tsx","app/staff/seats/seats.css"]},
  {"id":"caption-truncate","name":"ListRow caption cut to one line with who asked","verdict":"variant","nearest":"list-row","size":"S","screens":["Discount requests"],"files":["app/staff/discounts/page.tsx","app/staff/discounts/discounts.css"]},
  {"id":"count-tile","name":"Dashboard count tile","verdict":"variant","nearest":"stat-card","size":"M","screens":["Reports"],"files":["app/staff/reports/_dashboard/panel.tsx","app/staff/reports/_dashboard/dashboard.tsx","app/staff/reports/reports.css"]},
  {"id":"panel-filter-popover","name":"Panel filter popover","verdict":"variant","nearest":"filter-groups","size":"M","screens":["Reports"],"files":["app/staff/reports/_dashboard/panel-filter.tsx","app/staff/reports/_dashboard/seats-year-filter.tsx","app/staff/reports/reports.css"]},
  {"id":"address-filter-state","name":"Filter shown at once, ahead of the page for it","verdict":"behaviour","nearest":"none","size":"M","screens":["Reports"],"files":["app/staff/reports/_dashboard/panel-filter.tsx","app/staff/reports/_dashboard/seats-year-filter.tsx"]},
  {"id":"form-parts-wrappers","name":"_form-parts pass-through wrappers","verdict":"use-kit","nearest":"select","size":"S","screens":["Reports","Staff and roles"],"files":["app/staff/_form-parts/filter-button.tsx","app/staff/_form-parts/choice-list.tsx","app/staff/_form-parts/day-picker.tsx","app/staff/_form-parts/tick-box.tsx","app/staff/_form-parts/disclosure.tsx","app/staff/_form-parts/date-field.tsx","app/staff/reports/_dashboard/panel-filter.tsx","app/staff/reports/_dashboard/seats-year-filter.tsx","app/staff/roles/history.tsx","app/staff/roles/new-role-form.tsx","app/staff/roles/role-pane.tsx"]},
  {"id":"dashboard-grid","name":"Dashboard grid: tiles beside a tall table","verdict":"layout-part","nearest":"cards-chips","size":"M","screens":["Reports"],"files":["app/staff/reports/_dashboard/dashboard.tsx","app/staff/reports/loading.tsx","app/staff/reports/reports.css"]},
  {"id":"table-wrap-override","name":"End-aligned table cells allowed to wrap","verdict":"kit-override","nearest":"table","size":"S","screens":["Reports"],"files":["app/staff/reports/_dashboard/leads-by-class.tsx","app/staff/reports/_dashboard/seats-by-class.tsx","app/staff/reports/reports.css"]},
  {"id":"table-group-rows","name":"Table with class heading rows and subtotal rows","verdict":"variant","nearest":"table","size":"M","screens":["Reports"],"files":["app/staff/reports/_dashboard/seats-by-class.tsx"]},
  {"id":"listrow-trailing-count","name":"ListRow with a big number at its end","verdict":"variant","nearest":"list-row","size":"S","screens":["Reports"],"files":["app/staff/reports/sibling-follow-up.tsx","app/staff/reports/reports.css"]},
  {"id":"rail-list-strip","name":"Role rail: side list that becomes a strip on a phone","verdict":"new-part","nearest":"list-row","size":"M","screens":["Staff and roles"],"files":["app/staff/roles/role-rail.tsx","app/staff/roles/page.tsx","app/staff/roles/roles.css"]},
  {"id":"leave-guard","name":"Ask before leaving unsaved changes","verdict":"behaviour","nearest":"save-bar","size":"L","screens":["Staff and roles"],"files":["app/staff/roles/role-pane.tsx","app/staff/roles/leave-guard.ts","app/staff/roles/new-role-form.tsx"]},
  {"id":"card-scroll-top","name":"Scroll a filling card back to its top","verdict":"behaviour","nearest":"save-bar","size":"S","screens":["Staff and roles"],"files":["app/staff/roles/role-pane.tsx","app/staff/roles/roles.css"]},
  {"id":"tick-list-changes","name":"Permission tick list with Added and Removed tags","verdict":"new-part","nearest":"form-parts","size":"M","screens":["Staff and roles"],"files":["app/staff/roles/role-pane.tsx","app/staff/roles/roles.css"]},
  {"id":"person-row","name":"Person in a role: name, email, status and actions","verdict":"new-part","nearest":"list-row","size":"M","screens":["Staff and roles"],"files":["app/staff/roles/role-pane.tsx","app/staff/roles/roles.css"]},
  {"id":"fieldset-disabled-dim","name":"Disabled form dimmed by the screen","verdict":"kit-override","nearest":"fields","size":"S","screens":["Staff and roles"],"files":["app/staff/roles/role-pane.tsx","app/staff/roles/roles.css"]},
  {"id":"history-timeline","name":"Staff and roles history list","verdict":"use-kit","nearest":"timeline","size":"S","screens":["Staff and roles"],"files":["app/staff/roles/history.tsx","app/staff/roles/roles.css"]},
  {"id":"audit-filter-row","name":"Audit filter row with Apply and reset","verdict":"variant","nearest":"list-toolbar","size":"M","screens":["Audit"],"files":["app/staff/audit/audit-filters.tsx","app/staff/audit/loading.tsx","app/staff/audit/audit.css"]},
  {"id":"table-phone-stack","name":"Table rows as two short lines on a phone","verdict":"kit-override","nearest":"table","size":"M","screens":["Audit"],"files":["app/staff/audit/audit-table.tsx","app/staff/audit/audit.css"]},
  {"id":"table-foot","name":"Entry count and pages under the table","verdict":"use-kit","nearest":"list-foot","size":"S","screens":["Audit"],"files":["app/staff/audit/page.tsx","app/staff/audit/audit.css"]},
  {"id":"pageheader-margin","name":"PageHeader bottom margin removed","verdict":"kit-override","nearest":"page-header","size":"S","screens":["Audit"],"files":["app/staff/audit/page.tsx","app/staff/audit/audit.css"]}
]
```
