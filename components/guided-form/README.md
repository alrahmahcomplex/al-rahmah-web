# Guided form and brand top bar (concept C)

React ports of the approved prototype (`c2.html` in the UX scratchpad, v2.10). Each component imports `guided-form.css`, which holds the keyframes and reduced-motion rules; it reads the tokens (`--gf-*`) from `app/tokens.css`, which the root layout loads. All classes there start with `gf-`. No component holds page words: pass every string as a prop, or take it from `components/brand/copy.ts`.

Import from `@/components/guided-form` and `@/components/brand`. The server helper `languagePromptNeeded` comes from `@/components/brand/language-cookie`.

## Brand top bar

```tsx
// Server page
import { languagePromptNeeded } from "@/components/brand/language-cookie"
const showPrompt = await languagePromptNeeded()

// Client form
<BrandTopBar variant="schools" language={language} showLanguagePrompt={showPrompt} onClearForm={clearEverything} />
<h1 className="sr-only">Fomu ya Udahili</h1>
```

| Prop | Meaning |
|---|---|
| `variant` | `"schools"` (parents, `/apply`) or `"complex"` (staff and code holders) |
| `language` | Current page language; the menu marks it pressed |
| `onClearForm?` | Adds "Futa fomu yote", which closes the menu and calls this. Open the page's `StartOverSheet` here, as the round Start over button does |
| `showLanguagePrompt?` | Renders `LanguagePrompt` wired to the menu button |
| `labels?` | Overrides for `BRAND_COPY[language]` |
| `menuButtonRef?` | Pass your own ref if you render `LanguagePrompt` yourself |

The language control posts to `setLanguage`, so the page re-renders through the cookie and the form keeps its React state. `BrandTopBar` includes `DocumentLanguage`, so drop the old `LanguageSwitch` from the page. Prototype CSS: `.top2`, `.markl`, `.mark`, `.badge`, `.menuwrap`, `.menu`, `.mitem`, `.mconfirm`.

`LanguagePrompt` (`.lp`, `.lp-*`, `.ld-*`) reads `show` once, on mount, and finishes its confirmation even after the server stops sending `show`. `catchMenuButton(el)` plays the menu button's pop and orange ring (`.menubtn.catch`).

## Progress bar

```tsx
<ProgressBar
  groups={[{ label: "Mwanafunzi", steps: 3, done: 2 }, { label: "Msimamizi", steps: 3, done: 0 }, { label: "Usaili", steps: 2, done: 0 }]}
  activeGroup={0}
  whoLabel={children.length > 1 ? "Mwanafunzi wa pili" : undefined}
  canBack={index > 0} onBack={goBack}
  canReset={index === 0 && nothingAnswered} onReset={startOver}
  labels={{ back: "Rudi", reset: "Anza upya" }}
  status="Mwanafunzi: hatua 3 kati ya 3"
/>
```

- `done` fills chips from the left; `current` (default `done` in the active group) draws the faint chip. Pass `current` when the parent reopens an earlier step.
- A group whose `done` reaches `steps` merges, gets the outline circle with a faint green body, which draws itself before its tick (decision 88), and, 820 ms later, the number cheers (pop, shake, bubbles, deep orange). A group already full on first paint shows the orange number without the cheer.
- `activeGroup` past the last group (the send step) keeps the last label in the chip. Hide the whole bar on the success screen.
- `status` goes to an `aria-live="polite"` line; build it with the page's words.
- `endReset`: from the second question on, Back keeps the left slot and Start over shows after the section chip (#511, v50). Pass `canReset` with it.
- `chipUp`: with `endReset` showing, the section chip moves centred above the bar (#513, v55). The Admission form uses it; staff forms leave it off.
- Back and Start over use the kit's set 1 icons as icon hosts, on the public forms and staff pages alike (#507): Start over's arrow head turns orange on hover; Back is one line, so only its circle tints.

Prototype CSS: `.bar-row`, `.navslot`, `.backbtn`, `.resetbtn`, `.prog`, `.pg`, `.who`, `.gn`, `.chip`, `.liquid`, `.ok`, `.secname`.

## Folding stack

```tsx
<GuidedStack>
  <GuidedHead key="h:students">Mwanafunzi</GuidedHead>
  <GuidedStep
    key="name:1"
    state={open === "name:1" ? "open" : "folded"}
    summary={done.has("name:1") && <SummaryRow label="Jina kamili la mwanafunzi" value={name} action={<ChangeLink onClick={() => openStep("name:1")}>Badilisha Jina</ChangeLink>} />}
    onOpened={(li) => { li.querySelector("input")?.focus({ preventScroll: true }); revealStep(li) }}
  >
    <QuestionTitle htmlFor="f-name">Mwanafunzi anaitwa nani?</QuestionTitle>
    <FieldInput id="f-name" value={name} onChange={...} aria-describedby="e-name" />
    <FieldError id="e-name" message={error} />
    <ContinuePill onClick={next}>Endelea</ContinuePill>
  </GuidedStep>
</GuidedStack>
```

- Render a step only once it is reached; render it open or folded after that. Keep the body rendered while folded so the fold can animate.
- Children of `GuidedStack` need stable `key`s. A removed child folds shut before it leaves; a new one unfolds. Pass `instant` for a full restart.
- The hidden half of a step is `inert`, so Tab reaches only the open question and the Change links.
- `onOpened(li)` runs after a step opens again (and on first paint with `openOnMount`). Focus the field there, or the `QuestionTitle` (it has `tabIndex={-1}` and takes a `ref`). `revealStep(li)` scrolls it into the top third: of the window, or of the nearest `data-stage-scroll` element on a staff page.
- `GuidedNote` holds a free row such as a kit `Note` or a student's folded line; `flush` takes the space above and below away, for a row that brings its own.
- `GuidedSubHead` is the 15px heading inside one student's part of a step (Mwanafunzi 2), with an `aside` such as Remove pushed to the right. It takes `tabIndex={-1}` so a step can focus it.

Prototype CSS: `.stack`, `.item`, `.step`, `.sum-w`, `.fold`, `.settled`, `.head`, `.note`, `.body`, `.sum`.

## Controls

| Component | Use | Prototype |
|---|---|---|
| `SummaryRow` | Folded answer. Default: tick dot and label on the left, right-aligned answer and action on the right, stacking when narrow. `stacked`: 13px grey label with right-aligned action (`ChangeLink small`) on the top line, full-width 16px bold answer underneath (`none` renders plain regular grey), and optional 13.5px `sub` line below | `.sum` / `.rowx` |
| `ChangeLink` | Change button on a folded row; give it an `aria-label` naming the student when there are several. `small` draws the 13px regular-weight link (with inline icon alignment) for `SummaryRow stacked` and `GuidedHead` `aside`; `tone="quiet"` turns it slate, for Remove beside a student's name | `.btn-text` / `.chg` |
| `QuestionTitle` | The kit `TaskTitle` as an h2, focusable; `htmlFor` makes it the field label; `hint` (with `hintId`) puts the grey help line 8px under it | `h2.q` |
| `Hint` (`inset`: 20px in, the password rule) | Grey help line, the kit's quiet text (`kit-quiet`) | `.hint` |
| `FieldInput` | Pill input, 52px, centred text; `invalid`, `icon`, `alignStart` | `.input` |
| `FieldError` | The kit's red line that folds open under a field and is read out at once | `.kit-err` |
| `ChoiceTiles` | Radios; `layout="rows"` (Boy/Girl, Day/Boarding and the custodian's The father / Someone else: tick on the right, an optional line under each label), `"two"` (year), `"four"` (relationship), `"pair"` (two big tiles with a line under each label, #511; no screen uses it since the custodian moved to rows) | `.choice`, `.seg`, `.cpk` |
| `DefaultTile` | One-tap answer with tagline, e.g. FORM 1 with "Wazazi wengi huchagua" | `.pop` |
| `ContinuePill` | Orange "Endelea ›" (`variant="go"`, chevron always added) or outlined (`variant="ghost"`, `icon="plus"` for "Ndiyo, ongeza mwanafunzi"); `pending` shows a spinner; `size="inline"` is the ghost pill at its own width, 52px high, beside a field (Check code), full width under 381px; `dimDisabled` fades it to 60% while disabled (Send again) | `.btn-go`, `.btn-ghost` |
| `NoticeBox` | Being replaced by the kit `Note` (#508); the Admission form uses `Note`. `tone` good, wait, bad or info; optional `role`; `size="large"` for 15px words; `pending` swaps the icon for a spinner while a check runs | `.notice` |
| `StepIcon` | A 64px Lavender Whisper disc holding one icon, above a step's title on the agent sign-up's Choose, Check your SMS, email and Set password steps (prototype v5) | `.disc` |
| `CallOffice` | The office's number as a tel link with the phone icon, at a sign-up step's foot; `label` is the line above it; `small` gives the public sign-in pages' smaller line and link | `.call` |
| `OfferNote` | Clock, title, body on orange tint; `pulse` for the entrance, `centred` on the success screen | `.offer` |
| `OfferPill` | "OFA YA MUDA MAALUM" pill (CSS uppercases it) that opens the sheet | `.offerpill` |
| `InfoButton` | ⓘ beside a discounted fee; `label` is its aria-label | `.ibtn` |
| `PriceAnchor` | Full fee vs saving. `was` is the struck fee and the new one, or with no `from` a plain line, such as the fee range under a range of savings. Leave `saving` and `was` out until the live route answers | `.anchor` |
| `Confetti` | Mount it on the success screen; `originRef` is the success tick. Skipped under reduced motion | `confetti()` |
| `LiveCountPill` | The application count; change `bumpKey` when the number changes | `.live-n.blk` |
| `Icon` | The prototype's line icons by name | `icon()` in core.js |
| `SwitchRow` | A whole-row switch with a small line under its label ("The father is the custodian", with his three names): a real checkbox, `role="switch"`. Tinted Whisper with an indigo line while on. The kit's `Switch` needs kit.css, so public pages use this one | `.swt.swrow` |
| `Reveal` | A part that folds open and shut (`open`), `inert` while shut, such as the custodian's name boxes under the switch | `.rv` |
| `TypeAheadField` | One option from a list (#511, v53): a faint match after the typed letters, taken with → at the end, Tab or Enter (Space when one fits); the arrow opens the list below the box, over the page, with a search box. `pinned` draws the first option with a line under it; `lead` and `optionLead` draw a pin or a flag; `flags` draws each country's flag, and a globe in the box until a country is picked. `value` is empty until a whole option is typed or picked. The list always opens downward: the box scrolls up first, room is added at the page's foot when needed, and under a phone keyboard the list is never taller than the room left. Tab in the list's search takes the faint match and moves to the next field; Shift+Tab goes back. A polite live region says the faint match, which is drawn and not in the box | `acField`, `.acw`, `.acp` |
| `useKeepFocusInView` | On a phone, the box that gets the caret (a tap, autofill, or Space or Enter in the name boxes) is brought above the keyboard and its autofill strip (#511, v54). The root layout mounts it for every page as `KeepFocusInView`; a form whose sticky bar is taller than 84px also calls it with that height. `revealStep` keeps a focused box above the keyboard too. `keepInView(el)` does it once | `keepInView` |

**Focus ring.** Every part here draws 3px of `--gf-focus-ring` (indigo at 47%), 2px out: 3.16:1 on Paper and 3.06:1 on Lavender Whisper. The choices, round buttons and switch get it from `guided-form.css`; the pills and links from `ring-(color:--gf-focus-ring)`.

`prefersReducedMotion()`, `foldMs()` and `buzz()` are exported for page code that times its own steps. The prototype's card frame (`.card`, 32px corners on phones, 40px from 640px, Indigo lift) and the lavender page wash stay with the page: use Tailwind there.

## Name boxes and the code box

Prototype v38. They live here, not in the kit, so the public forms (#403, #404) and the staff screens import the same parts and no public page loads the kit's stylesheet. Field names follow the names contract on #400.

```tsx
const LABELS = { first: "First name", middle: "Middle name", last: "Last name" }

<PersonNameBoxes aria-labelledby={titleId} labels={LABELS} value={person} onChange={setPerson} invalid={{ lastName: !person.lastName }} aria-describedby="name-error" />
<StudentNameBoxes aria-labelledby={titleId} labels={{ ...LABELS, student: "Student’s name", father: "Father’s name" }} />
<FullNameBox name="brought_by_name" aria-label="Their full name" />   {/* check hasTwoNames() before saving */}
<CodeBox name="code" aria-label="Discount code" placeholder="Discount code, e.g. ABC-123" />
```

| Part | Layout | Posts |
|---|---|---|
| `PersonNameBoxes` | First across, Middle and Last side by side (an agent, a custodian) | `firstName`, `middleName`, `lastName` |
| `FatherNameBoxes` | First and Middle side by side, Last across | `fatherFirst`, `fatherMiddle`, `fatherLast` |
| `StudentNameBoxes` | The student's name across, then the "Father's name" group in the father layout | `firstName`, `fatherFirst`, `fatherMiddle`, `fatherLast` |
| `FullNameBox` | One box, spaces kept ("Who brought the students") | its `name` |
| `CapitalsBox` | One box in capitals, spaces kept: a previous school's name (#511, v52) | its `name` |
| `LastNameChoice` | Which of the father's names is the student's last name (#511, v50): two tiles showing the name each gives, folding open once his middle and last names are typed, his last name picked to start with. Put it under `StudentNameBoxes` | its `name` (`father_last` or `father_middle`) |
| `CodeBox` | The Admission form's box, for an agent's code or a Promo code: capitals, no spaces; three letters followed by a digit get the hyphen between them (AAN132 → AAN-132) and a hyphen typed again there is dropped; anything else, such as a Promo code (SAVE10, KARIBU2026, AS-135, $AVE), stays as typed; at most 20 characters | its `name` |
| `AgentCodeBox` | An agent's code only, ABC-123: three letters, the hyphen by itself, three digits; anything else is dropped and a repeated hyphen ignored | its `name` |
| `CodePicker` | `CodeBox` with an arrow that opens the codes to pick from under a search box, Promo codes first, then agent codes, each A to Z, and a faint completion of the first listed code the typed letters begin (Tab or → takes it). The list opens in the page's flow, pushing what follows down. Register Students reads the list from `usable_discount_codes` | nothing; the caller keeps `value` |

```tsx
<CodePicker value={code} onValueChange={setCode} options={codes} listState="ready" aria-label="Discount code" placeholder="Discount code, e.g. ABC-123" />
```

- **The labels are the placeholders**, inside the boxes, and each box's name for a screen reader. Never put a label above them. Name the group with `aria-labelledby` (the question's title).
- **Typing:** capitals; Space ends a box and moves to the next, a pasted full name spreads across the boxes, Backspace in an empty box goes back to the one before, Enter moves on instead of sending the form. The last box keeps its spaces (BIN SALIM). While a phone keyboard is composing a word, nothing changes until the word is done.
- Every box is `required` unless `required={false}`. `names` changes what a box posts as, such as `students[0][firstName]`; `value` and `onChange` take the contract's object. The last box can end in a space while typing: save `cleanName(value)`.
- A Promo code of three letters then a digit (EID2026) gets the hyphen too. A lookup that takes both kinds of code tries the code as typed, then without that hyphen; the database never holds two codes that differ only by it (`discount_code_key`).
- `typeInNameBox`, `cleanName`, `hasTwoNames`, `formatCode` and `formatAgentCode` are the plain rules, for a server check or a test.

## Confirmation number

Six boxes for a number sent by SMS (#503), from prototype v57. Since v60 they close into the kit’s outline circle with a faint body (green with a tick, red with a cross), drawn circle first, as FinishMark is. It has its own stylesheet, `confirmation-number.css` (`gf-otp-*`).

```tsx
const boxes = useRef<ConfirmationNumberHandle>(null)
<ConfirmationNumber
  ref={boxes}
  label="Namba ya kuthibitisha"
  digitLabel={(n) => `Tarakimu ${n} kati ya 6`}
  onComplete={async (code) => ((await check(code)) ? "ok" : "bad")}
  onSettled={(result) => (result === "ok" ? next() : showNote())}
  autoFocus
/>
```

- `onComplete` runs on the sixth digit, a paste or an SMS autofill. The boxes stay locked until it answers `"ok"` or `"bad"`; a throw counts as `"bad"`.
- `onSettled` runs once the tick or the cross has landed: move on, or show the note under the boxes. The part shows no words of its own.
- `boxes.current.reset()` empties the boxes and focuses the first, for "Jaribu tena" or after a new number is sent.
- `disabled` locks the boxes.
