# Kit

The staff app's components in the Admission form's design language (DESIGN.md, Components), measured from the approved prototype, version 13, with the look of version 38: thin 0.75px lines (`--gf-stroke`), icon set 1, line illustrations, outlined red and dark orange buttons, tinted notes and toasts, and the finish mark. Each component imports `kit.css`; its classes start with `kit-` and read the `--gf-*` tokens from `app/tokens.css`. No hex colour may be written here (`scripts/design-lint.mjs`). No component holds page words: pass every string as a prop.

Import from `@/components/kit`. Every piece, in every state, is on the design site: design.alrahmahcomplex.or.tz, or `/design` locally (it was `/staff/kit`), a page per part at `/parts/<id>`. Each piece is a part in `lib/design-site/catalog.ts`, which feeds its page, the sidebar, llms.txt and the MCP server; a test fails when a file here belongs to no part. Check a change there against the prototype's "Design system" page.

**Quiet text on a tint.** Slate Quiet (`--gf-quiet`) reads 4.5:1 only on white. The kit's quiet text (captions, table headings, keys, hints) reads `--kit-quiet`, and every part the kit tints sets it to Quiet on tint (`--gf-quiet-on-tint`): notes, toasts, the finished state's numbers, hovered and current list rows, a hovered table row that opens, a hovered `ChoiceTiles` row, the highlighted option in a `Select`'s list, a file dragged over the `FilePicker`, the tab track. A box of your own on Lavender Whisper, Chrome or Mist, or on a note's tint, sets it too, and so does a quiet class of the screen's own (`color: var(--kit-quiet, var(--gf-quiet))`):

```css
.my-tinted-box { background: var(--gf-whisper); --kit-quiet: var(--gf-quiet-on-tint); }
```

**Focus ring.** Every kit control's ring is 3px of `--gf-focus-ring`, 2px out (3.16:1 on Paper, 3.07:1 on Lavender Whisper), and so are the guided form's parts (`ChoiceTiles`, the `GuidedTask` controls), from `guided-form.css`, on staff and public pages alike. A control drawn outside the kit takes the same ring with the `kit-focus` class (the Kiswahili | English switch).

## Use this, not that

A staff screen uses only the kit. The old parts are left only for the public pages that still use them.

**Kit first.** When a screen needs a part that is not here, or a part here does not fit, ask the owner first. With a yes, the part is added or changed here first, never kept as a one-off copy: drawn on the prototype's Design system page, then built here, or in the icon, illustration, guided-form or brand folder DESIGN.md names for it, given its part in `lib/design-site/catalog.ts` and its card on the Design system page in every state, then used (DESIGN.md, The Kit First Rule). A screen's CSS lays kit parts out; it does not change their look.

| Use | Not |
|---|---|
| `Button` (`variant`, `size`, `pending`), `ButtonLink` (`newTab` for an outside address such as a WhatsApp message) | `ui/button`, `staff/pending-button`; `variant="bad"` for `ui/button`'s `destructive`; a raw `kit-btn` class on an `<a>` |
| `RoundButton` | `ui/button` with `size="icon"` |
| `TextLink`, `TextLinkTo` (a link to a page inside a line; `tap` for a 44px target on its own line; `inText` for the size of the line or cell around it; `external` for another site in a new tab; `ink` keeps the line's own colour inside an error line; `scroll={false}` keeps the page where it is; `disabled` is Slate Quiet with no underline) | an underlined `ui/button` `variant="link"`, a hand-made underlined `Link`, a hand-made column that centres a text link on its own line (the kit centres it straight in a `FinishedState`, a sign-in card or a `FieldStack` in one) |
| `TaskTitle` (26px, `size="big"`, `intro`, `focusable`) | a public page's own Exo title and intro line; a guided form's question (`QuestionTitle`) |
| `PublicCard` (`as="div"`, `stack`, `centred`) | a public form page's own white card class (the Admission form, the Discount code's `CARD`) |
| `MenuDangerRow` (`icon`, `menuItem`) | a hand-made red row at a menu's foot (Sign out, Clear the whole form) |
| `CodeDisplay` (big, `size="small"`) | a hand-made dashed code box |
| `OptionalField` | a hand-made "My WhatsApp number is different" link and box that pops in |
| `FieldWithButton` | a screen's own row of a box and its button |
| `StartOverSheet` (its words: `START_OVER_WORDS` in lib/start-over-words.ts) | a form's own Start over sheet or red box |
| `FeeSummary`, `Saving`, `IconList` | hand-made fee rows, a hex-coloured total or saving box, lucide icons in a list |
| `CopyResult` | a hand-made Copy link beside a number |
| `QuietLink` (a quiet 44px-tall link on its own line, indigo and underlined on hover; `plain` for an address another host may answer, such as Staff sign-in) | a plain `Link` or `<a>` restyled under a card |
| `CallOffice` (a centred label over the office number as a phone link with its icon; `small` under a link request) | a hand-made "Call the office" line |
| `SignInField`, `SignInPasswordField` (the sign-in card's 44px boxes, the icon at the start, the label as the placeholder; the password box's eye shows every password box at once) | a sign-in page's own icon box or password box |
| `GuidedPasswordField` (a guided form's password box with the lock; `toggle` adds the eye) | a guided form's own password box or eye button |
| `CodeText` (a code in mono, as typed) | a code in a screen's own mono span |
| `TypedText` (a value kept as typed in the mono face, the line's own size and colour; `spaces` keeps every space) | a screen's own monospace span for a file's raw values |
| `PlainList` (short lines 6px apart at 14px; `indent`, `bullets`) | a screen's own `ul` with its size, gap and discs |
| `CompareGrid` with `Attempt` (what was typed beside what is on record; attempts under a dashed line) | a hand-made `dl` grid of typed and held values |
| `PopHead` (words and a TextLink over a Mist line at a column filter's top) | a hand-made line above a filter's list |
| `ChangeLines` (the fields a log entry changed, a quiet line each; `trail` after a Mist line on the left, a record's History) | a hand-made list of "field: was → now" lines |
| `PopoverBody` (tags, words and links under a popover's title) | a hand-made column of lines in a popover |
| `WideOrRoundButton` (a ghost button with words, a round icon button on a phone) | two buttons, one hidden by screen CSS |
| `SchoolFields` with `useSchoolFields` (`guided` for one at a time) | a previous school's name, Private or Public, region and country built by hand |
| `Field` (its words inside, as the placeholder), `NamedField` (name inside the box, for a box that opens filled; `words` for a name, mobile or email; `locked` with its reason), `FieldError` | `ui/input`, a label above the box |
| `FieldTable` | a label on every box of a grid of boxes |
| `YearPicker` (the 8rem year box and a small ghost button, "Open year" unless `button` says otherwise; takes a field's props) | a hand-made year box and button (WhatsApp groups, Fee schedule) |
| `ChoiceTiles`, `DefaultTile`, `ChipButtons` | `ui/radio-group`, `ui/select` for a few short options |
| `Select` | a native `<select>`, `ui/select` |
| `FieldPair` (`collapse`: one under another on a phone) | a hand-made row of two fields that share the width |
| `FieldStack` (`as="form"`, `narrow`, `start`), `FieldGroup`, `TextLines` (`as="li"` for an entry in an `EntryList`), `CardStack narrow` (`"centre"` to centre it) | a hand-made flex column of a form's fields, a hand-made 6px column of a field with its hint and error, a hand-made 2px column of short lines, a hand-made 36rem cap on a card's parts |
| `DateField`, `DateTimeField`, `Calendar` | `<input type="date">`, `datetime-local`, `ui/calendar` |
| `YearBand` | a hand-made "Joining in 2027" band with its own icon and Change Year link |
| `ReadOut` (`name` names its message box, as "SMS text") | a ready message under its own label in a hand-made tinted box or in quotes |
| `TextArea` | `ui/textarea` |
| `PageStack`, `SkeletonPage stack`, `SkeletonPage fill` (a page that fills the stage: its last block takes the height left) | a page's own flex column of cards with its own gap, a loading page's own copy of the shell's fill rule |
| `Columns` (`fixedSide`, `stretch`, `collapse="page"`, `rail`) | a page's own two-column grid, a page's own container breakpoint for one, a page's own list rail beside a detail |
| `ButtonRow` (`links`, `centre`, `stack`, `halves`, `wide`), `ActionLine`, `ButtonLine` | a screen's own flex row or column of buttons or links with its own gap; a line with its action pushed to the end; a button with a line beside it |
| `Checkbox`, `Switch` | `ui/checkbox` |
| `Tabs` (links), `TabSwitch` (panels on one screen) | hand-made tab links, `FilterPills` as tabs |
| `Pagination` | hand-made page links, Load more |
| `Avatar`, `AvatarGroup`, `InitialsDisc` | hand-made initials circles |
| `Tooltip` | a `title` alone on an icon button |
| `StepSlider` | a bare `<input type="range">` |
| `Accordion` | a stack of `Disclosure`s for questions |
| `PersonNameBoxes`, `StudentNameBoxes`, `FatherNameBoxes`, `FullNameBox`, `CodeBox` from the guided form | one free-text name field, a code field without the hyphen |
| `Disclosure` | `ui/collapsible`, `<details>` |
| `LinkBox` (a saved link in mono on Lavender Whisper under its 13.5px label; `urlRef` lets a refused copy select it) | a link shown as plain text in a card (WhatsApp groups, the agents' waiting code and profile) |
| `FilePicker` (`look="area"` for the large dashed area a sheet has) | a bare `<input type="file">` |
| `FilterPills` | `ui/button` toggles, tabs |
| `StatusChip`, `Tag`, `TagRow`, `StatusWord`, `NewBadge` | `components/status-chip`, `ui/badge`, an icon put inside a tag by hand, a screen's own row of chips, a status word coloured in a screen, a hand-made New pill |
| `KeyFigure`, `Change` | a big number or date sized in a screen, its label beside or missing; an old value and an arrow styled in a screen, a struck price written by hand (`Change strike`) |
| `Card` (`stack`: its parts 14px apart with no wrapper; `reading`: at most 48rem), `CardHead`, `CardStack`, `CardPart` (`end`: its children in a row at the right, a lone Delete; `bare`: no line or padding over it, where it opens the card or follows nothing), `Beside` (a part with a small button at its right), `SubHeading`, `TaskCard`, `LockCard` (a page shut behind a password), `InsetBox` (`tone`: `wait`, or a Lavender tint `whisper`, `chrome`, `mist`; `centred`: its parts and words centred), `CardStickyFoot` | `ui/card`, a `kit-card-stack` class written on a card, a section, a div or a form, a hand-made card head with buttons, screen CSS that stacks a card's parts, a hand-made ruled part under a Mist line and its heading, screen CSS that toggles a part's line, a hand-made row of a part and its Edit button, a hand-made outlined or tinted box inside a card, screen CSS that sticks a card's actions to its foot |
| `PageHeader`, `PageActions`, `pageTitle` | the old shell's `HeaderActions` and `HEADER_ACTIONS_ID` |
| `RecordHeader`, `RecordSince`, `RecordHeaderSkeleton` | a hand-made header on a student's record: initials, name, chips, the facts line and the actions |
| `StepCard`, `ClosedCard`, `PersonCardHead` | a hand-made Next step card, a closed-application card, a card head with an initial, a name and chips |
| `ChangePreview`, `AffectedList` | a hand-made "Before you save" or "If you grant it" list, a bulleted list of the children a change reaches |
| `ListRow` | hand-made rows |
| `Table` (`strongRow`, `stack="lines"`, `stackIntro`) | `ui/table`, hand-made bold group and subtotal rows, screen CSS that restyles a two-line table on a phone |
| `CellNote` | a hand-made quiet line under a table cell's value |
| `SwitchValue` | a hand-made value line under a Switch |
| `SubPage`, `SkeletonBackPill` | a hand-made flex column around a sub-page, a skeleton pill with its own margin |
| `KeyValueList`, `KeyValueRows` (`join`), `Section` (`actions`, `legend`, `note`, `as="section"`), `SectionTitle` (`flush`, `rule`) | hand-made `dl` grids, a hand-made column of rows carrying on a list, a hand-made `kit-sec-title` heading or legend, a title-and-link row, a hand-made quiet line under a section's title |
| `KeyFacts` | a hand-made row of facts under a record page's title |
| `ValuePanel` in a `ColumnHeader`'s `filter` | a hand-made list of tick boxes in a column's popup |
| `Timeline` | a hand-made list of dated entries |
| `Note` (`pending` while a check runs), `NoteLines` (`list`, `steps`) | `ui/alert`, screen CSS that stacks a note's lines or numbers its steps or puts its button beside or under the words, a button spinner in a note |
| `EmptyState`, `LoadingState`, `FinishedState`, `FinishMark`, `useFocusFinishedTitle` | `staff/empty-state`, `staff/success-mark` on a finished task, a hand-written effect that focuses its title |
| `IconDisc` (an icon in a 64px Lavender Whisper disc; `featured`, `step` above a step's title) | a hand-made disc of an icon, the guided form's old `StepIcon` |
| `PageError`, `ErrorReference` (the reference line alone) | a hand-made Try again row and reference line on an error page |
| `NoAccess` | "Not available to your role", "not found" or an empty list shown for missing access; with `ask` and `home`, a page a role can't open |
| `OtherSchoolCard`, `OtherSchoolLine` | a hand-made card or line for a student in a school the viewer can't see |
| `SiblingRows` | hand-made Sibling group rows |
| `AccessRequestCard` | a hand-made access request |
| `RoundButtonLink` | a `Link` styled as a round button |
| `BackPill` | a ghost `ButtonLink` restyled as "‹ Home" above a sub-page |
| `BackButton`, `PageHeader back={{ fallback }}` | a fixed Round Back link, a "Back to Home" button under a page, or a hand-made `history.length` check |
| `GoBackOrHome`, `useCameFromApp`, `useGoBack` | a fixed "Back to …" link on a not-found page, or a hand-made `history.length` check |
| `SkeletonBlock` (`reading` for a `Card reading`), `SkeletonRows` (rows of blocks under a card's title, 10px apart), `SkeletonList` (a list page's whole outline; `status` for the Status box), `SkeletonTool` (one box of a list's tools at its own width), `SkeletonSectionTitle`, `SkeletonGuided` (a guided task's card in its column), `SkeletonReadWithEdit`, `SkeletonSeatTiles` | `staff/page-skeleton`'s `Bone`, `ui/skeleton`, screen CSS that spaces a card's loading rows, a list page's own outline with its tools' widths in screen CSS, a kit class name (`kit-card-reading`, `kit-sec-title`, `kit-rwe`, `kit-tiles`, `kit-lfoot`) typed on a loading page's blocks |
| `Icon` from `@/components/icons` | `lucide-react` |
| `ContinuePill` from the guided form | stays the guided form's own Continue; elsewhere use `Button size="wide" chevron` |
| `InPlaceForm` (`as="section"` for a step with no submit) | a hand-made form under a dashed line on a record's card, or screen CSS for its gap and width |
| `Sheet`, `ConfirmSheet` (a decision: its button and Cancel), `InlineEditor`, `InlineFields`, `LockedFields`, `SheetSteps`, `SheetFootCount`, `SheetDeleteSection`, `ReadWithEdit` | `ui/dialog`, `ui/sheet`, `ui/alert-dialog`, the guided form's old bottom sheet |
| `Popover`, `PopoverClose`, `ActionMenu`, `ActionMenuItem`, `MoreMenu` (a page's round More button, `PageHeader more`), `FilterPopover` | `ui/popover`, `ui/dropdown-menu` |
| `ExportSheet`, `PrintSheet`, `ImportSheet` (a standard table's files), `PrintTable`, `PaperPages` (the printed page) | an export, print or import sheet of a page's own, print rules in screen CSS |
| `LabelledSearchBar` | a hand-made round search bar with a name and an action |
| `SearchResults` (`keys="wide"`, `trailingOnPhone`, `under`); `searchBoxKey` for its box's arrows and Esc | a hand-made list of search results under a search box, screen CSS that hides its key foot or tags on a phone or places it under its box, or a hand-written arrow and Esc handler |
| `StatCard`, `StatCardHoverButton`, `StatColumn` (stat cards beside a chart) | a hand-made number card, screen CSS that hides a card's button until hover, a screen's own grid of stat cards |
| `StepTrack`, `StepTrackStopped` | a hand-made stepper, or a Declined line drawn in its place |
| `BrandLockup` | the round logo and school name drawn in a shell |
| `RoundLogo` (`size` 44, 34 or 36) | a hand-made `next/image` of the round logo |
| `LogoLoader`, `LogoMark` | a hand-drawn logo emblem; no screen uses them yet (a loading page shows its skeleton blocks) |
| `Shell`, `BareShell` (`components/kit/shell/`) | a site's own frame, sidebar or stage |
| `BellFrame`, `BellLine`, `CountPip`, `PersonPill`, `AccountMenu`, `TopBarSearch` (the box alone: `TopBarSearchField`) | a hand-made bell, count pip, person pill, account menu, top-bar search box or its results |
| `RoundButton quiet` | screen CSS that takes a Round button's outline away |
| `KeyHint`, `KeyCap` | a bare `<kbd>`, a shortcut written out in words |
| `toast` and `Toaster` from the kit | `toast` from `sonner`, `ui/sonner` |
| `Seat`, `SeatDrawing`, `Padlock` | a desk, a seat number or a padlock drawn in a page |
| `ClassroomMap` (desks placed by `seatLayout`) | a grid of seats laid out by a screen |
| `SeatTiles`, `StreamTable`, `SeatBar` | hand-made counts or bars of seat kinds |
| `SampleTile` (`tone`: `chrome`, `indigo`, `line`; `as="figure"` for a picture with a caption; the design site only) | a gallery tile drawn in the design site's own CSS |
| `TileGrid` (count cards as children, the tall table as `side`, a card across under them as `wide`), `CountFigure` | `kit-cgrid-*` class names on a screen's cards, a hand-made grid of count cards beside a table |
| `StreamRow`, `StreamRows`, `StreamMeter` | hand-made stream rows or fill bars on Seats |
| `SeatCapsules`, `SeatCapsuleKey` | hand-made seat capsules or their key |
| `TableFigure` | a red figure styled in a screen's table |
| `kit-text`, `kit-quiet`, `kit-small`, `kit-strong`, `kit-meta`, `kit-pre`, `kit-nowrap`, `kit-break`, `kit-measure`, `kit-num` (classes in `kit.css`) | a screen's own class for body text, quiet text, small text, a strong word, quiet words inside a line, a note kept as typed, a value kept on one line, a long word broken (Tailwind `wrap-anywhere` or `break-words`, an `overflow-wrap` rule), a hand-set reading width (`max-w-[62ch]`) or numbers that line up |
| `kit-prose`, `kit-spec`, `kit-reading`, `kit-swatches`, `kit-outs`, `kit-out`, `kit-addr`, `kit-standin` (classes in `kit.css`, the design site only) | the design site's own reading text, spec lines, reading sample, swatches, helper outputs, address pill and grey stand-in cards |
| `FoldedButton`, `ProgressBar still`, `StillPopup` | a hand-drawn still picture of the folded button, the progress bar or a popup on the design site |
| `Table pick`, `SelectionBar` | hand-made tick boxes in a table, or a bar or progress bar over ticked rows |
| `ClassPicture`, and `classPictureImage` to turn it into a PNG | a picture of a class drawn by a screen, or a screenshot of one |
| `rainConfetti` | the Admission form's `Confetti` (that burst stays on the Admission form until it moves to v38) |
| `orLost` and `SAVE_LOST` from `@/lib/save`; `useLatestAnswer` for a lookup as the person types (design/behaviours/saving-and-lookups.md) | a `try`/`catch` around each Server Action, a hand-made timer and ticket for each lookup |
| `tzs`, `wholeTzs`, `formatCount`, `counted`, `spacedPhone`, `localMobile`, `initials` from `@/lib/format`; `tanzaniaTime`, `tanzaniaDay`, `tanzaniaClock`, `formatDateIn` from `@/lib/school-calendar` (design/behaviours/formatting.md) | a formatter written in a screen: `toLocaleString`, a `new Intl.DateTimeFormat`, a +255 regex |
| `copyWithToast` and `selectToCopy` from the kit; `copyText`, `openBlankTab` and `sendTab`, `whatsAppShareHref`, `downloadCsv` and `saveFile`, `readTabItem` and `writeTabItem` from `@/lib/` (design/behaviours/browser.md) | `navigator.clipboard` in a screen, `window.open("", "_blank")`, a hand-built wa.me link, a hand-made download link, `sessionStorage` in a form |
| `useRememberedRows`, `useLatestPick`, `scrollStageToTop`, `scrollCardToTop`, `writeListAddress`, `ScrollToAnchor`, `useInBrowser` from the kit; `pageAfter` from `@/lib/list-board` (design/behaviours/lists-and-pages.md) | a rows cookie read in a list, `document.querySelector("[data-stage-scroll]")`, a hand-written first-page rule, a filter's own list of picks still loading, a list's own `replaceState`, `closest(".kit-card-body")`, `useSyncExternalStore` for a browser flag |
| `useOpenWithToday`, `useFreshOpen` and `useFreshState` (a hook-owned step, such as Recreate, calls `start()` when its step begins and holds each value with `useFreshState`), `useLastShown`, `focusNextFrame`, `focusNextFrameInPlace`, `focusSheetTitle`, `afterFold`, `keepShowing`, `answerAgain`, `answerPause`, the named waits `START_OVER_WAIT` and `FINISH_WAIT`, `useCountdown`, `prefersReducedMotion`, `useSearchShortcut`, `useAnnouncer` and `LiveAnnouncer` from the kit; `MotionProvider` from `components/kit/motion-provider`; `laterDay` and `formatSeconds` from `@/lib/` (design/behaviours/sheets-and-focus.md) | a hand-written Opening… transition, a `laterOf` and an opening counter, a remembered row in a sheet, `requestAnimationFrame` focus, a `scrollIntoView` on a field, a re-pick click handler, a wait in milliseconds written on a screen, a `setInterval` countdown, a `matchMedia` reduced-motion check, a document `keydown` shortcut, an `aria-live` region emptied by hand |
| `useLeaveGuard(dirty)` and `askBeforeLeaving(to)` from the kit (design/behaviours/browser.md) | a screen's own `beforeunload`, link-click capture or Back guard for unsaved changes |
| `TurnstileWidget` from `components/kit/turnstile-widget` (`stack` inside a form's `FieldStack`); the bell's memory from `components/kit/shell/bell-seen` (design/behaviours/saving-and-lookups.md, browser.md) | a second Cloudflare widget, a bell's own localStorage |

The shell (`Shell`, #322) draws every staff route, the agents app and the design site; ESLint refuses the old parts in every file under `app/staff/` (#332). Its page column carries `data-rise="page"` (`rise.css`), so each block of a page rises on a page change; mark a narrow column or a grid `data-rise="group"` to stagger its own blocks.

## Buttons

```tsx
<Button size="wide" chevron onClick={next}>Continue</Button>
<Button variant="ghost" size="wide" icon="plus">Yes, add a student</Button>
<Button size="small" pending={saving}>{saving ? "Saving…" : "Save"}</Button>
<Button variant="bad" size="wide" onClick={clear}>Yes, clear the form</Button>
<Button variant="ghost" size="slim" icon="copy" onClick={copy}>Copy message</Button>  {/* 52px pill, 16px: plain actions stacked in a card */}
<Button variant="warn" size="small" onClick={withdraw}>Withdraw request</Button>
<ButtonLink href="/staff/applicants" size="wide" chevron>Open Applicants</ButtonLink>
<ButtonLink href={`${PORTAL_ORIGIN}/auth`} variant="ghost" size="slim" chevron wrap>Open the staff portal</ButtonLink>  {/* wrap: a long label takes a second line, centred */}
<RoundButton icon="back" label="Back" />            {/* 44px; 40 for the top bar, 36 to close a sheet */}
<TextLink onClick={edit}>Edit</TextLink>
```

One `go` button per screen (The One Invitation Rule), and it is the only filled one. `bad` is outlined red, for a step that removes, declines or clears; `warn` is outlined dark orange, for a step back that can be undone. Never fill a button red. `pending` keeps the button focusable, sets `aria-busy` and `aria-disabled`, drops the chevron and refuses clicks and form submits; change the label in the same render. A `RoundButton` hosts its icon's active state on hover: set 1, indigo at rest, turns its detail orange. So do a `ListRow`'s featured disc, the date field's calendar while it is open, the `FilePicker`'s area (on hover and while a file is dragged over it) and the `CodeChip`'s copy button; see `components/icons/icons.css`. Any element can host it with `data-icon-host=""`. Icons are never grey: inside a button they take the button's colour, elsewhere they are indigo unless their part gives them a tone.

## Fields

No label above a box (design/components/inputs.md). The label's words are the box's `placeholder`, and the same words are its name: `aria-label`, or a visually hidden `<label>`. The help line and `FieldError` stay under the box.

```tsx
<Field placeholder="Admission Number" aria-label="Admission Number" icon="search" invalid={!!error} aria-describedby="no-error" />
<FieldError id="no-error" message={error} />
<Field size="compact" alignStart unit="TZS" inputMode="numeric" placeholder="Amount" aria-label="Amount in TZS" />
<Field icon="mail" type="email" placeholder="Email (optional)" aria-label="Email (optional)" />
```

`size`: `full` (52px, 17px), `compact` (44px) or `search` (40px on Lavender Chrome, left-aligned). Compact and search text is 16px under 861px, so iOS does not zoom. `alignStart` for long free text; `alignEnd` for amounts in a column. `unit` puts a quiet unit inside the box: at the start (`TZS`, the default) or with `unitAt="end"` (`%`). It is not read out, so the name says it ("Amount in TZS"). A unit at the start takes the icon's place: give one or the other. Phone, WhatsApp and email boxes carry their icon: `phone`, `chat`, `mail`. `FieldError` folds open when it has a message and is a `role="alert"`; `small` makes it 12.5px and at most 32ch wide, for a table cell. A code box is `code` (monospace capitals at the box's width) or `width="code"` (the same, at most 12rem); `NamedField` takes `code` too. Its line is `FieldHint inset`, with `tone="ink"` for what it found and `tone="bad"` for a refusal. `caps` shows a name in capitals (a previous school); save it in capitals.

`LiveName` shows the whole name as it is typed under name boxes (`label`, `name`, and an `id` for a box's `aria-describedby`); empty, it keeps its line. `NamePair` puts two names side by side to compare (`a`, `b`, each a `label` and a `name`).

```tsx
<NamedField id="seats" name="Seats" icon="seats" inputMode="numeric" defaultValue="40" />
<NamedField id="score" name="Score" icon="reports" size="compact" unit="%" inputMode="numeric" defaultValue="78" />
<NamedField id="name" name="Full name" icon="user" size="compact" words defaultValue={agent.name} />
<NamedField id="code" name="Code" icon="tag" size="compact" value={agent.code} locked="3 applicants carry this code, so it stays." />
<DateField id="paid" name="paid_on" label="Paid on" defaultValue={today} />            {/* icon "today" unless given */}
<DateTimeField id="at" name="contacted_at" label="When" icon="clock" defaultValue={now} />
```

The named look is for a box that opens already filled, where grey words could not show. A number or a date stays centred; `words` starts the value after the name (128px in, 116px on a phone), for a name, a mobile or an email. `KeyFacts` takes up to four `{ name, value }` facts, each with an optional `action` after the value (the `CopyButton`, Send invite), a quiet `note`, `code`, `href` or `quiet`. `locked` takes the reason the box can't change: the box turns pale with a grey value and the lock at its end, stays focusable and read-only, and the reason sits under it, linked by `aria-describedby`. `NamedField`'s `size` is `full` (52px, the Seats sheets) or `compact` (44px); its `unit` sits at the end. A date's `label` (its `name` is the posted field) draws the icon and name inside the box; at 520px and under they are hidden from view and the box looks like the plain date box, while the label still names the input. There, while the box is empty, the name shows as its grey words in place of "DD/MM/YYYY" (drawn from `data-name`, silent to a screen reader), and goes when a character is typed or a day is picked.

```tsx
<FieldTable
  label="Annual school fees, in TZS"
  columns={[{ heading: "Day" }, { heading: "Boarding" }]}
  rows={["Nursery", "Secondary"]}
  cell={({ row, column, labelledBy }) => <Field size="compact" alignEnd name={`fee-${row}-${column}`} aria-labelledby={labelledBy} />}
/>
```

`FieldTable` lays boxes out in columns: one heading per column, the row's name at its start. It is a table to screen readers, and `labelledBy` names each box by its row and column ("Nursery Day"). A `narrow` column is 7rem, for a share in %. On a phone a row's name sits above its boxes; `shortNames` keeps short names ("First") on the line.

```tsx
<PasswordField aria-label="Password" name="password" showLabel="Show password" hideLabel="Hide password" invalid={!!error} aria-describedby="pw-error" />
```

`PasswordField` is the pill field with the lock and a round eye button that shows and hides the password (`eye`, `eye-off`). It takes a field's props except `type`, `icon` and `size`.

```tsx
<CodeBlock label="~/.codex/config.toml" copyValue={settings} copyLabel="Copy settings" copiedMessage="Copied" copyFailedMessage="Couldn’t copy. The text is selected: press Ctrl+C.">
  {settingsShownWithTheSecretMasked}
</CodeBlock>
```

`CodeBlock` shows a command or a few lines of settings with the code chip's copy button. What it shows and what it copies are separate, so a secret can show masked.

```tsx
<MessageBox id="share-message" aria-label="Message to send" value={message} onChange={setMessage} copyLabel="Copy message" copiedMessage="Message copied" copyFailedMessage="Couldn’t copy. The message is selected: press Ctrl+C." />
```

`MessageBox` is a ready message the person can change before sending, with the same copy button. It grows with its text. `ReadOut label="Read this to each family:"` shows words staff read out, or a ready message to send (Home's Activity log sheets): the label in Small over a `MessageText`, 6px down. Its `ref` is the message's, for a Copy button's `shown`.

## Form parts

The parts from prototype version 18 (the card "Form parts on the student’s record"). Each works controlled (`value` and its change handler) and uncontrolled inside a plain form (`name` and `defaultValue`), and posts what the native control posts, so no server action changes. None has a label above it: a `Select` and a `TextArea` take the label's words as `placeholder` and `aria-label`, and a date takes `aria-label`, a `label` (the named look) or a `<label htmlFor={id}>` that is visually hidden.

```tsx
<Select id="type" name="type" placeholder="Payment type" aria-label="Payment type" options={[{ value: "full", label: "Full payment" }]} />
<DateField id="paid" name="paid_on" max={today} aria-label="Payment date" aria-describedby="paid-hint" />   {/* posts "YYYY-MM-DD" */}
<DateTimeField id="at" name="contacted_at" max={now} aria-labelledby="at-label" />  {/* posts "YYYY-MM-DDTHH:MM" */}
<TextArea id="why" placeholder="Why is it refused?" aria-label="Why is it refused?" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
<Checkbox label="Pre-Form One programme" hint="Its fee is charged on its own." checked={on} onCheckedChange={setOn} />
<Disclosure variant="boxed" label="More options" open={hasError}>…</Disclosure>
<FilePicker id="csv" name="file" accept=".csv,text/csv" required title="Drop the CSV here or choose a file" chooseLabel="Choose file" />
<RoundButton icon="filter" label="Filter Visited applicants" on={filtered} />
```

- **Select:** a 44px pill that opens our own list, as wide as the field, below it or above when there is no room. `placeholder` is the empty field's words, in Slate Quiet so they meet 4.5:1 (#414), and the quiet heading in the list, never a choice. `""` can be a real option ("Anyone"): the field shows the placeholder only when no option has its value. Escape closes the list only, so it works inside a `Sheet` or a `Popover`. It is a combobox with options, not a menu.
- **The date parts' contract:** `onChange(value, { unreadable })` gives "YYYY-MM-DD" (or the datetime-local value), and "" with `unreadable: true` while the field holds text that is not a date. Never save while `unreadable` is true. In a `<form>` the part blocks the submit itself, `noValidate` forms and form actions included (its own submit listener runs before React’s `onSubmit`); a save that is not a form submit, such as a button’s `onClick`, must check `unreadable` itself.
- **DateField:** typed day first (DD/MM/YYYY), with our calendar behind the button; a pasted "2026-09-05" is read too. Half-typed text stays. While the text cannot be read, the field is invalid (its own line, never the browser's bubble, and focus moves to it on submit), and a form that skips validation posts `unreadable:` and the text, which every date action refuses. `min` and `max` grey out days and month arrows and hide "Today" when today is outside them; a typed date outside them is posted as typed, for the server to refuse. Text that is not a date shows "Type the date as day/month/year…" once the person leaves the field.
- **DateTimeField:** the date, then a 104px 24-hour time; "930" becomes "09:30". It posts the datetime-local value, and "" when both halves are empty; a half that is wrong, or missing while the other is filled, shows its own sentence and blocks the submit. `id` goes on the date input, so a `<label htmlFor>` names only that input; name the date and time together by passing the label's id as `aria-labelledby`:

  ```tsx
  <span id="at-label" className="sr-only">Contacted at</span>
  <DateTimeField id="at" name="contacted_at" aria-labelledby="at-label" />
  {/* the group is "Contacted at"; its inputs are "Date" and "Time, 24-hour clock" */}
  ```
- **Calendar:** the month grid open in a box, `mode="day"` or `"week"`. `onPick` gets the clicked day; a caller that keeps weeks turns it into its Monday (`mondayOf` in `dates.ts`).
- **Checkbox and Switch:** with `label`, the whole row is the target; without it, name the box with a `<label htmlFor={id}>`. A tick box is saved with its form; a switch takes effect at once, with no Save button.
- **Disclosure:** `plain` (chevron first) or `boxed`. `open` opens or closes it from outside; the person can still fold it after. Closed content is inert; a field inside that stops its form from being sent opens it.
- **FilePicker:** a real file input inside the area, so `required` and the form's post work. Drop a file on it or press Choose file.
- They are built on the primitives themselves (base-ui Select, Checkbox, Switch and Popover; react-day-picker), so they carry the kit's own look and set 1 icons.
- These parts carry their own fixed words (the two messages, the calendar's names) in `DATE_WORDS`; pass `words` to change one.

What the browser no longer checks for you, so the server's own refusal (already there) is what holds:

| Part | Attribute | In the browser |
|---|---|---|
| `DateField`, `DateTimeField` | `min`, `max` | Grey out days in the calendar only. A typed date outside them is posted as typed. |
| `DateField`, `DateTimeField` | `required` | Holds the form with the browser's own message while the field is empty, as a kit `Field` does. |
| `DateField`, `DateTimeField` | text that is not a date | Holds the form with the part's sentence, `noValidate` forms included (see the contract above). |
| `Select` | `required` | Holds the form, moves focus to the pill and gives it the invalid look (`aria-invalid`) until a choice, as the prototype does; no sentence. A caller's own `invalid` wins. |
| `Select` | `size` | `field` (default), the 44px pill. `chip`, the 30px line chip with the chevron for a choice at a card's top right (the agents' admission year on Home, 28 Nov 2026); its list opens aligned to the chip's right edge, and a 44px tap area surrounds it. |
| `Select` | `fit` | The field size only: as wide as its words, for a list's toolbar (the Enrollment year beside the search); it tightens on the narrowest phones. |
| `FilePicker` | `accept` | Filters the file dialog; a dropped file of another type is still taken. |

Under reduced motion the popups appear at once and the tick and chevrons do not move.

## Picked parts (prototype v38)

The parts the owner picked on v38's Design system page (#402). Their styles are in `picked.css`.

```tsx
<Tabs label="Application sections" tabs={tabs} current={href} scroll={false}><TextLink>Clear search</TextLink></Tabs>
<TabSwitch label="Charts" tabs={[{ value: "week", label: "This week", panel: <WeekChart /> }]} value={tab} onChange={setTab} />
<TabSwitch label="Charts" fill compact tabs={…} />  {/* Home's chart: fills a column card; 11.5px tabs in a container 520px or narrower */}
<Pagination label="Applicant pages" page={page} pageCount={12} href={(p) => `/staff/applicants?page=${p}`} previousLabel="Previous page" nextLabel="Next page" pageLabel={(p) => `Page ${p}`} />
<Avatar initials="RM" name="Rehema M." size={40} tone="orange" />
<AvatarGroup people={people} label="Rehema M., Asha Saidi and 5 others" />
<Tooltip label="New requests"><RoundButton icon="bell" label="New requests" /></Tooltip>
<StepSlider min={0} max={25} step={5} value={percent} onValueChange={setPercent} unit="%" aria-label="Discount, percent" />
<Accordion items={[{ title: "Who sees the family’s Discount code?", content: <p>…</p> }]} />
```

- **Tabs C, sliding track:** equal tabs on a Lavender Whisper track; one indigo pill slides to the chosen one (at once under reduced motion). `Tabs` are links, for a page's sections or a search param; the pill moves on the click, before the page arrives. `TabSwitch` is a tablist with one panel, for sections inside one screen. Left and Right arrows, Home and End move along both; in `TabSwitch` they choose the tab too. A long label is cut with an ellipsis, so keep labels short. `scrolls` keeps each tab at least 56px wide, so a year shows whole, and lets the track scroll sideways when they don't fit, with the chosen tab brought into view (WhatsApp groups' saved years).
- **Pagination A, numbered pills:** for a list longer than 10 rows. At most seven places: the first and last page always, `…` for the rest (`pageWindow`). `href` makes links (a server page); `onPage` makes buttons (a client part). Nothing shows for one page.
- **Avatars B, soft tints:** `indigo`, `orange` or `green`; sizes 24, 32, 40 and 56. `AvatarGroup` stacks 36px avatars in those tints in turn, then "+3".
- **Tooltips A, light:** white, the thin line, the soft shadow, above the button on hover and keyboard focus; Escape hides it. It removes the button's `title`, so the browser's own tooltip does not show too. The button keeps its name.
- **Slider B, steps with labels:** a native range input, each step's value under the track. Write the chosen value in words beside it.
- **Accordion A, separate cards:** one open at a time; each question is a heading (`headingLevel`, 3 by default) holding its button.
- **Stepper A, chip bar:** the guided form's `ProgressBar` (see `components/guided-form/README.md`); a staff task gets it through `GuidedTask`.
- **Name boxes and the code box** are the guided form's (`components/guided-form/README.md`, Name boxes and the code box), so the public forms use them too.

## Choices and filters

`ChoiceTiles` and `DefaultTile` are the Admission form's own (see `components/guided-form/README.md`); `big` gives the 56px Exo tile the kit page shows. `ChipButtons` (40px) and `FilterPills` (36px) are toggle buttons with `aria-pressed` in a named group. `ChipButtons` centres its rows; `align="start"` starts them at the left, under a label on the left:

```tsx
<FilterPills label="Filter by status" options={statuses} value={filter} onChange={setFilter}>
  <TextLink onClick={clear}>Clear</TextLink>
</FilterPills>
```

When the filter is a page or a search param, give each option an `href` and pass `current` (the href on screen, or `null`) instead of `value` and `onChange`. The pills are then links in a `<nav>` named by `label`, so the filter works without JavaScript and Back returns to it; the current one has `aria-current="page"` and the pressed look. Use it rather than `Tabs` when there are many filters or long labels, which the equal tabs would cut.

```tsx
<FilterPills label="Agent status" options={[{ label: "Pending", href: "/staff/agents" }, { label: "Retired (3)", href: "/staff/agents?status=retired" }]} current={href}>
  <Link href={clearHref}>Clear search</Link>
</FilterPills>
```

In a list's toolbar, a filter that takes several choices is a `ChipPicker`: the Select's pill opening small select chips. `grow` lets it take the room the other tools leave in their row on a phone, so it keeps one size whatever is picked, as on Interviews.

## Chips

`StatusChip status="Visited"` for a lead's status or closure mark, the only place a status is styled. `Tag tone="wait" | "ok" | "bad" | "line" | "taken" | "boys" | "girls"` for everything else; other tags on a lead use `line`, a Taken seat `taken`, who a stream takes `boys`, `girls` or `line` (Mixed), and a plain fact (a year, a count) no tone. `Tag icon="check"` puts a 14px icon before the words in the tag's own colour. Chips side by side go in a `TagRow`, 6px apart; `RecordHeader` puts its chips in one.

## Cards, header and lists

```tsx
export const metadata = { title: pageTitle("Applicants") }

<PageHeader title="Applicants" subtitle="Every student, from Applied to Enrolled." actions={<ButtonLink href="…" size="small" chevron>Register students</ButtonLink>} />
<Card title="Needs you today">
  <ListRow icon="interviews" title="3 interviews today" caption="The first is at 10:00" href="/staff/interviews" />
</Card>
```

A card with buttons beside its title takes `actions`: `<Card title="Sibling group" actions={<ButtonLink …>Open family</ButtonLink>}>` opens with a `CardHead`. Use `CardHead` on its own for a head the card can't draw, such as an h3 (`level={3}`), a quiet title (`quiet`) or a line under the buttons (`note`). Put the body in a `CardStack`, which spaces its parts 14px apart.

Cards side by side go in a `Bento` (prototype v40, Design system): every card in a row is as tall as the tallest, its content at the top, and a short last row fills the width, so no hole is left. It takes one column, two from 580px of its own width and three from 880px; `columns={2}` stops at two. A card with `data-bento="full"` spans the row. Put full cards first or last, or start a new `Bento` after one (back-to-back grids sit 14px apart, like one grid). The last row counts only the cards that show: a full, hidden or empty card is left out, and an empty card takes no place.

```tsx
<Bento columns={2}>
  <Card title="Student" data-bento="full">…</Card>
  <Card title="Parent or guardian">…</Card>
  <Card title="Family">…</Card>
</Bento>
```

A page's cards, one under another, go in a `PageStack`, 18px apart. A `Bento` straight in it takes the same 18px, not its own 14px on top (the design site's pages). A form's or a sheet's fields keep their own 12px. A `ListFoot` straight in a `PageStack` sits 12px under its table or card; its `action` sets one link or ghost button at its end in place of the page numbers (the agents' Students "See all" and Show more). A loading page takes `SkeletonPage stack` for the same 18px. A main column beside a side column is `Columns`: 18px apart, the side 0.9 of the width, or a fixed 300px with `fixedSide`. `stretch` makes both columns as tall as the taller one. They fall to one column under a 1000px window, or when only one column has anything in it. The Family page, Home and the agents' Home and student page use it. `collapse="page"` falls to one column under 820px of the page's own width (its nearest inline-size container, which the page must set), whatever the window: Home's top row, whose check-in bar, label and Find the family don't fit beside the 300px column below that. Home's chart row falls at that width too (home.css), as well as under a 1000px window. `rail` sets a list on the left beside what it picks: 272px and 16px apart, both as tall as the row, and under 768px a strip above, the rest taking the height left (Staff and roles' role rail).

```tsx
<Columns>
  <PageStack>{students}</PageStack>
  <PageStack>{custodians}{fees}</PageStack>
</Columns>
```

Buttons side by side go in a `ButtonRow`, 8px apart and left-aligned; `links` spaces a row with text links in it 14px across, and `centre` centres the row under a centred part; `halves` gives two buttons half the row each, 10px apart (Register students' finish, the class-move question); `wide` puts two Wide buttons one under another, 12px apart (Clear the form, the first-visit language card); a form in place (`InPlaceForm`) keeps it on the left. A card head's buttons stay in `CardHead`'s `actions`.

`StatCard` is a number card, such as Home's two (#520): `title` names the region, `icon` draws the 18px icon before it, `value` is the number, `trend` takes the `change` and its spoken `label`, `actions` takes the round buttons on the right of the title row, and `children` fills the bottom, such as Home's 7-day line. Hovering the card or focusing a button in it turns the icon's detail orange and shows a round highlight behind it; the screen draws none of this itself. A `StatCardHoverButton` in `actions` shows only while the card is hovered or holds focus, and always on a touch screen (Home's Reset). Home's two sit in a `StatColumn` beside the chart (Columns `fixedSide stretch`): one under another sharing its height, side by side once the column runs the page's width, one under another on a phone.

```tsx
<StatCard title="Interviews today" icon="interviews" value={14} trend={{ change: 3, label: "3 more than the same day last week" }} actions={<RoundButton icon="calendar" label="Open the calendar" size={40} />}>
  <Spark days={days} />
</StatCard>
```

`PageHeader` is the page's one `h1`; its `actions` sit on the title's row, a `subtitle` under both. `tags` puts a record's status tags after the title. `back={{ fallback, within: "/staff" }}` puts the 40px Round Back (`BackButton`) left of the title: it returns to the page before it in the tab when that page is under `within`, and follows `fallback` otherwise; `school="primary" | "secondary"` puts the School tag after the count, for someone who sees one school only. `flush` drops the space under it, for a page whose own gap spaces its parts (Audit); its `SkeletonHeader` takes `flush` too. A client part deeper down adds an action to its slot with `<PageActions>`. `actionsStay` keeps the actions right of the title at every width, with the subtitle under both, 18px above the page: the Agents app's headers. A `Card` with a title is a region named by it; `flat` drops its shadow and keeps it 18px 20px inside at every width (Home's chart), and `list` makes it 8px above and below for a card that holds only rows. `TaskCard` is the one lifted card on a page.

`ListRow` is a link with `href`, a button with `onClick`, a plain row otherwise; `icon` draws the featured disc, `leading` takes a Line tag instead. `wrap` lets a row with a long trailing button break on a phone: the text takes the full line and the button drops under it, lined up with the text. `Table` takes `columns` (`header`, `cell`, `align: "end"` for money, which never wraps, with `wrap` for counts that may hold words, `rowHeader` for the cell that names its row, such as a name) and `rows`; `onOpen` makes rows focusable, opened by click or Enter, named by `rowLabel`. `total` adds the bold total row. `more={{ rows, label }}` keeps rows under a fold row at the end; `stack` turns each row into a block on a phone, each cell under its column's `stackLabel`; `stackIntro` shows above it only then, carrying what the hidden headings said (a re-application's two dates). `KeyValueList` items take a `reason` line and `numeric`; in a hand-written `dl.kit-kv`, a `<small>` in a key is the key's own reason line. `Section` heads a part of a card or sheet. `Timeline` lists what happened, newest first, as the prototype v38 Design system page draws it: each item has a `title`, a `meta` line (who and when), an optional `tone` (`ok` green, `wait` orange; indigo otherwise) and children below, such as the fields an edit changed; `label` names the list. `Note tone="info" | "good" | "wait" | "bad"` takes a `role`: `status` for news, `alert` for a failure. Each tone is a faint tint with a thin line in its own colour.

## States

- `EmptyState` (title, hint, at most one action, or `clear`: the Clear the search and Clear filters text links), inside the card where the list would be. `illustration`: `search` when nothing matches (the default), `done` when nothing is due, `inbox` when no request waits, `oops` for a failure with Try again, `locked` for no access, `notfound` for a page that is not there (with `GoBackOrHome` and `heading={1}` when the state is the whole page).
- `NoAccess thing="applicants" request={{ state: "ask", to: "IDRISA MOHAMED" }} onRequest={…}` where a role can't see a page or its data: the `locked` picture, "You don’t have access to applicants.", who gets the request, and Request access. `state: "sent"` shows the ghost Request sent, not pressable; `state: "declined"` with `by` and `on` shows Request again. `sending` turns the button into Sending… while the request is sent. It reads and sends nothing itself. With no `request`, for a page a role can't open: `ask` is the line saying who to ask and `home` the address of a ghost Small Back to Home (`app/staff/forbidden.tsx`).
- `OtherSchoolCard` (Family page) and the rows of `SiblingRows` with `otherSchool` show a student in a school the viewer can't see: name and class only, with the padlock line (`OtherSchoolLine`).
- `SiblingRows rows={…}` draws the Sibling group's children, one line each, and the fee rule once at the foot; the card's heading and its requests stay with the screen. A row's `note` puts a prompt to act under its line, such as "Granted: fee edit needed."
- `AccessRequestCard name from when permissions onAdd onDecline` draws a waiting access request on Staff and roles. `selected` says every permission asked for is already selected (by default when `permissions` is empty); `declining` turns Decline into Declining… while the decline is sent; `disabled` holds the buttons while another change is sent.
- `LoadingState label="Finding the family…"` while a task waits; `role="status"`. `illustration="sending"` for longer work such as a batch.
- `FinishedState` inside a `TaskCard`: the finish mark, title, hint, `results` (Admission Numbers), then notes and the next actions as children, 16px apart. `resultsLook="stacked"` puts each label over its 24px number with an `action` (`CopyResult`); a result's `tag` sits 5px under its label (Check in's Registered for interview); `rise` brings the rows in one after another. `mark` swaps the finish mark for the `IconDisc` with a featured icon, for a result that is not a success, and `picture` for a 150px line illustration (the expired staff invite); `mark="none"` shows no mark, and without a `title` the state holds only its children (a failure with nothing to name). `role="alert"` or `"status"` when the page should announce it. `level={1}` when the result is the whole page; `titleRef` and `markRef` when the page focuses the title or bursts confetti from the mark.
- `FinishMark` is that mark on its own: the live Admission form's 84px green circle, drawn, then its tick left to right. Pass it (its `ref`) to `rainConfetti`.
- The pictures are `Illustration` from `@/components/illustrations`: line drawings in style C, "Soft circle", never isometric. They move until removed and stand still under reduced motion.
- `SkeletonList` is a list page's whole `loading.tsx` (Interviews, Applicants, Re-applications): the header, the tools at their own widths (or `tabs`, the search and one pill width each), the table's card and the count line.
- `SkeletonBlock` builds a page's `loading.tsx`: Skeleton Lavender blocks with a moving sheen (still under reduced motion) at the real sizes (`shape="pill"` or `"card"`), inside an element with `role="status"` that names what is loading.

## Guided form

A staff task that asks one question at a time (registration, check-in) uses the Admission form's engine inside `GuidedTask`. The questions are `GuidedStack`, `GuidedStep`, `GuidedHead`, `SummaryRow`, `QuestionTitle`, `Hint` and `ContinuePill` from `@/components/guided-form` (see its README); the fields, choices, notes and links are the kit's.

```tsx
<GuidedTask
  progress={{ groups, activeGroup, canBack, onBack, canReset, onReset, labels: { back: "Back", reset: "Start over" }, status }}
  finished={saved ? { title: "2 students registered", hint: "Give the family these Admission Numbers.", results, children: actions } : null}
>
  <GuidedStack>
    <GuidedHead key="h:s0" aside={<TextLink onClick={remove}>Remove</TextLink>}>Neema Juma Salim Mrisho</GuidedHead>
    <GuidedStep key="s0.cls" state="folded" summary={<SummaryRow label="Class" value="STD 5" action={<TextLink onClick={change}>Change</TextLink>} />}>…</GuidedStep>
  </GuidedStack>
</GuidedTask>
```

- The task card sits in a 640px centred column. The progress bar sticks to the top of the stage's scroll area, with Back and Start over drawn with the set 1 icons (Start over's arrow turns orange on hover; Back is a plain chevron).
- The stage's scroll area sets `--kit-stage-pt` to its top padding and carries `data-stage-scroll`; `revealStep` then scrolls it instead of the window. Without them the bar sticks to the window's top.
- `finished` swaps the card for `FinishedState`: its title takes focus, the finish mark draws, and `rainConfetti` bursts from it once. Wait 950ms after the save before setting it, so the last group's cheer plays first.
- `GuidedReveal open` unfolds part of an open question once the answers before it allow (a phone field after a choice, Continue once the question is complete); closed, it takes no space and is inert.
- Reduced motion: folds are instant with a 120ms fade; the cheer, bubbles and confetti are off.

The kit page's "Guided form" card plays a registration with the prototype's questions.

## Sheets

```tsx
<Sheet
  open={open}
  onOpenChange={setOpen}
  placement="centre"
  title="Sibling · 10%"
  hint="Latifa Omari Juma Hassan"
  closeLabel="Close"
  foot={
    <>
      <Button size="wide" chevron onClick={grant}>Grant the discount</Button>
      <Button variant="ghost" size="wide" onClick={refuse}>Refuse</Button>
    </>
  }
>
  <Note tone="wait">…</Note>
</Sheet>
```

`placement`: `centre` for a review or a confirmation, `side` for a row's record, `bottom` to rise from the bottom everywhere. Under 720px every sheet rises from the bottom. The head (title, `hint`, `chips`, Close) and the foot stay put; only the children scroll. Focus moves to the title, Tab stays inside, Escape and the backdrop close it, and focus returns to whatever opened it. The body joins the tab order only while it scrolls, so the keyboard can scroll a long body and a confirmation whose words are all in `hint` goes from Close straight to its foot. On a phone the foot follows `visualViewport`, so it stays above the keyboard. `hintId` gives the hint an id, so a field in the sheet can point at it with `aria-describedby`. Keep the sheet mounted and drive `open`, so it can slide out; remount it with a `key` to start a form afresh. A sheet that mounts already open waits one frame, then opens with the same motion as any other; while another sheet is on screen (one it replaces, such as a delete view swapped in, or one beneath it) it opens at once, as before. A `KeyValueList` in a sheet keeps 14px above and below it, as the prototype's does.

While a save runs, pass `busy`: Escape, the backdrop and Close then leave the sheet open. The foot's Cancel (or Keep it, Stay) takes `aria-disabled={pending}`, never `disabled`: it looks dimmed, does nothing, stays in the tab order and is read as unavailable. Keep the sheet open until the answer comes, then close it. Wrap the fields in `<LockedFields locked={pending}>`, a fieldset with no frame, margin or padding, so nothing changes mid-save. `dim` fades a form switched off as a whole once to 0.7 (Staff and roles' Invite someone). A question whose words are all in `title` and `hint` (Sign out?) passes no children; the body stays, empty.

When the sheet's opener is gone by the time the sheet closes (Send to many: Send replaces the bar's buttons with its progress), pass `finalFocus` with a ref to the part that took its place, so the keyboard lands there and not on the page. Leave it out and the keyboard goes back to the opener.

A step that moves on after a pick inside the sheet (Check in's Choose a class) does so in `onClosed`, which runs once the sheet has closed and its close motion has ended, never on a timer.

Three sheet parts one screen uses today: `SheetSteps` in `chips` for a sheet that goes through steps (Import applicants), `SheetFootCount` above the foot's button for what it acts on (Export applicants), and `SheetDeleteSection` as the last part of an edit sheet, with the delete button or a `note` saying why it can't (a stream's pencil sheet). `AssigneePicker` shows who a record is assigned to, with Assign or Change, and the staff to pick from (Applicants' side sheet).

A small edit on the record opens inline in the sheet's body, not as a second sheet:

```tsx
{editing && (
  <InlineEditor saveLabel="Save" cancelLabel="Cancel" onSave={save} onCancel={() => setEditing(false)}>  {/* tone="bad" | "warn" for a confirm, pending while it saves */}
    <Field size="compact" autoFocus aria-label="Father’s full name" … />
    <FieldError id="father-error" message={error} />
  </InlineEditor>
)}
```

It draws the dashed line and the small Save and Cancel; when it closes, focus goes back to the link that opened it.

## Menus and popovers

```tsx
<Popover trigger={<RoundButton icon="bell" label="New requests" size={40} />} title="New requests" closeLabel="Close">
  <ListRow icon="discounts" title="New discount request" caption="…" onClick={open} />
</Popover>
<Popover size="narrow" trigger={<button …>…</button>} title="Rehema M." description="Admissions Manager" closeLabel="Close">
  <PopoverClose render={<Button variant="ghost">Sign out</Button>} />
</Popover>
```

`size`: `wide` 340px (the bell), `narrow` 230px (the account menu). It opens below its button, aligned to its end. Rows sit straight under the title, round to 14px on hover and drop the link chevron. Tab stays inside; Escape or a click outside closes it and focus returns to the button. `closeLabel` names a Close that only screen readers see.

```tsx
<ActionMenu trigger={<Button variant="ghost" size="small" aria-label="More actions">More</Button>}>
  <ActionMenuItem onClick={() => setDialog("decline")}>Decline</ActionMenuItem>
  <ActionMenuItem variant="bad" icon="trash" onClick={() => setDialog("delete")}>Delete</ActionMenuItem>
</ActionMenu>
<FilterPopover label="Filter Seats by class" on={filtered} title="Seats by class">
  <div><Select prefix="Enrollment year" … /></div>
</FilterPopover>
```

`ActionMenu` is a menu of actions: a narrow popover of full-width 34px rows, no title unless it is given one (`title="Move to…"`). `MoreMenu` is the page's own: the round More button in `PageHeader more`, holding what a page needs now and then, such as Import, Export and Print; its `ref` is the button, for a sheet's `finalFocus`. Each `ActionMenuItem` closes it, then runs; a page goes in as a `ButtonLink size="small"`. `FilterPopover` is a panel's filter: the 40px round Filter button, its dot lit while `on`, opening a popover of choice lists 12px apart that apply at once.

## Toasts and confetti

```tsx
toast("Fee saved. The change and its reason are in the audit log.", { tone: "good" })
toast("The batch stopped early. Its report shows how far it got.", { tone: "bad" })
rainConfetti(markRef.current)
```

`toast` shows one sentence at the bottom for 2.6s, in the middle of the page area (the sidebar left out) and at most that area less 32px wide; a new one replaces it. `tone` is the note's: `info` (the default) for news, `good` for a save, `wait` for a warning, `bad` for a failure, which is read out as an alert. Each is a faint tint with a thin line and its icon. It goes to the kit's `Toaster`: the `Shell` mounts it once with its stage as `within` (staff, agents, the design site), and a public page without the shell mounts its own, as the Admission form and the Discount code pages do. `rainConfetti(mark)` waits for the finish mark's tick, then bursts from its centre: 60 pieces under 600px, 85 wider, mixed shapes in orange, indigo and green only. Without a mark it finds the last one on the screen. Both, and every sheet, honour reduced motion: sheets fade in place, the toast does not rise, the mark is drawn at once and there is no confetti.
