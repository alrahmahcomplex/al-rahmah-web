# Area 2: applicants, interviews, follow-ups, re-applications, reopenings

75 findings in 96 files (repo `al-rahmah-web` at `c775e152`). By verdict: new-part 12, variant 22, use-kit 14, kit-override 6, old-part 1, behaviour 16, layout-part 4.
The area has no shadcn (`components/ui`), no lucide and no inline `<svg>`. Its debt is parts drawn in screen CSS, mostly in `app/staff/applicants/[id]/lead.css` (140 lines, prefixes `lr-`, `sg-`, `fs-`, `fe-`), which the Interviews side sheet also imports.
The parts with the most uses: the labelled field (about 45 uses), the hand-made text classes (over 120), hand-titled cards with `kit-card`/`lr-card` (25), the green "saved" line (7), the red error line (12), and links drawn as links (`lr-link`, `ra-number`, `rq-number`, `fu-phone`, `sg-name`).

All paths are from the repository root. "Uses" lists every place found with grep on the class or component name.

## Findings

### The student's record (`app/staff/applicants/[id]/`), parts shared across its panels

**labelled-field**
- name: Field with its label above, a hint under it, and its error
- what: A wrapper that puts a 13px Ink 600 label above a kit control (Field, Select, DateField, TextArea, ChoiceTiles legend), a 12.5px quiet hint under it, and wires `id`, `aria-describedby` and `aria-invalid`. Rest and invalid states only; the invalid look comes from the control.
- where: defined as `Field` render-prop at `app/staff/applicants/[id]/lead-editors.tsx:90`; hand-written copies at `decide-discount.tsx:120`, `decide-reopening.tsx:200`, `decline-lead.tsx:140`, `decline-lead.tsx:157`, `mark-lead.tsx:92`, `mark-lead.tsx:109`, `sibling-group.tsx:295`, `fee-edit.tsx:316`, `reopen/request-form.tsx:48` (all under `app/staff/applicants/[id]/`), `app/staff/applicants/export-sheet.tsx:163`. Render-prop uses: `lead-editors.tsx:235,247,258,296,414,426,437,455,469`, `follow-up-dialogs.tsx:203,217,282,296,310,437,452,463,475,504,516,535,556`, `record-payment.tsx:286,304,320`, `adjust-payment.tsx:231,251,264,280,296`, `prior-sibling.tsx:97,109`, `request-discount.tsx:65,77`, `referral-editor.tsx:160`, `interview-result.tsx:135,163`, `record-visit.tsx:113`. Choice legends drawn with the label class: `lead-editors.tsx:271`, `follow-up-dialogs.tsx:492`, `interview-result.tsx:152`, `gender-sheet.tsx:149`, `decide-reopening.tsx:118`, `export-sheet.tsx:186` (`ap-legend`), and the uppercase group heading `export-sheet.tsx:200` (`ap-group-title`). Screens: record (every tab), its sheets, Export sheet.
- styles: `lead.css:78-80` (`lr-field`, `lr-label`, `lr-hint`, 3 lines), `applicants.css:30-34` (`ap-field`, `ap-label`, `ap-legend`, `ap-group-title`, 5 lines).
- nearest: `fields` (kit `Field`, `NamedField`, `FieldError`); README: "Each takes its name from a `<label htmlFor>` the caller places", but the kit has no part for that label.
- verdict: new-part. A `FormField` (label, hint, error, ids) and a matching legend for `ChoiceTiles` and checkbox groups.
- size: M. Small to build; about 45 call sites to move.
- risk: e2e and unit tests find fields by label text (`getByLabel`), so ids and label wording must not change. `aria-describedby` joins hint and error ids in several places.

**error-line**
- name: Red error sentence under a field
- what: `<p role="alert" class="lr-error">`, 14px red, shown when a required answer is missing. It shows at once, with no fold-open.
- where: `app/staff/applicants/[id]/decide-discount.tsx:138`, `decide-reopening.tsx:130,220`, `decline-lead.tsx:177`, `father-school.tsx:129,346`, `fee-edit.tsx:112` (`ErrorLine`), `mark-lead.tsx:125`, `sibling-group.tsx:312`, `withdraw-reopening.tsx:44`, `reopening-section.tsx:124`, `reopen/request-form.tsx:68`; also as a status colour in `referral-editor.tsx:181`.
- styles: `lead.css:40` (1 line).
- nearest: `fields` (`FieldError`, which `re-applications/[id]/apply-field.tsx:75` and `mark-reviewed.tsx:42` already use).
- verdict: use-kit. `FieldError`.
- size: S. Swap 12 elements.
- risk: `FieldError` folds open and keeps its space empty when closed; tests that wait for `role="alert"` text still pass.

**text-styles**
- name: The screens' own text classes
- what: Paragraph and span looks repeated in every screen: body 14px Ink (`lr-text`, `ap-text`, `ra-text`, `iv-text`), quiet 14px (`lr-quiet`, `ap-quiet`, `iv-quiet`, `ra-quiet`, `ra-count`), small 12.5px quiet (`lr-small`, `ap-small`, `ap-reason`, `lh-note`, `iv-sn-rule`, `ra-sub`), strong (`lr-strong`, `ap-strong`), pre-line (`lr-pre`), tabular numbers (`lr-num`, `lr-number`, `ra-mono`), nowrap (`ap-nowrap`, `iv-nowrap`, `ra-nowrap`). Tailwind sizes (`text-lg`, `text-2xl`, `text-sm`, `font-semibold`, `line-through`) are mixed into the same elements.
- where: `lr-quiet` 41 uses, `lr-hint` 25, `lr-text` 17+, `lr-strong` 6+, `lr-small` 5, `lr-pre` 5 across `app/staff/applicants/[id]/*.tsx`; `ap-*` in `applicants-list.tsx`, `import-sheet.tsx`, `export-sheet.tsx`, `applicant-sheet.tsx:178`; `iv-*` in `interviews/interview-sheet.tsx:161,165,180,185,193`, `interviews-board.tsx:214,245,257,265,308`; `ra-*` in `re-applications/[id]/page.tsx`, `re-applications-table.tsx`, `comparison-table.tsx`.
- styles: `lead.css:28-40` (13 lines), `applicants.css:14,19,26,35-38,45` (8), `interviews.css:17-19,32-33` (5), `re-applications.css:5,9,11,22-23,32` (6), `history.css:4-6` (3). About 35 lines that say the same thing five ways.
- nearest: none. The kit has `kit-num` and the quiet token (`--kit-quiet`) but no text part.
- verdict: new-part. A small `Text` part (tone body, quiet, small; weight; numeric; pre-line), or named kit text classes, so screens stop redefining them.
- size: M. Over 120 call sites, all mechanical.
- risk: `lr-quiet` uses `--gf-quiet` directly, not `--kit-quiet`, so on a tinted box it falls below 4.5:1 (README, "Quiet text on a tint"). Moving it fixes that, and the change shows on screen.

**saved-line**
- name: Green "saved" sentence after an inline save
- what: `<p role="status" class="lr-saved">` in green 600 that stays under the card after a save ("Student details saved."). It hides itself when empty. Some hold a link (WhatsApp blocked).
- where: defined `app/staff/applicants/[id]/lead-editors.tsx:60` (`Saved`); used `lead-editors.tsx:183,363`, `follow-up-dialogs.tsx:97`, `record-payment.tsx:109`, `adjust-payment.tsx:98`, `family-panel.tsx:129`, `record-visit.tsx:62`, `referral-editor.tsx:93`, `interview-result.tsx:79`; hand copies `interview-fee.tsx:51`, `register-interview.tsx:65`, `group-invitation-send.tsx:62,114`, `result-release-send.tsx:139,185`.
- styles: `lead.css:38-39` (2 lines).
- nearest: `toast` (DESIGN.md Toasts: "A save that closes its sheet confirms with a toast"); `note` tone `good`.
- verdict: use-kit. `toast(…, { tone: "good" })` where the form closes. Use `Note tone="good" role="status"` where the line must stay, such as WhatsApp blocked or the SMS to send.
- size: S.
- risk: e2e specs may wait for the sentence on the page after a save; a 2.6s toast changes that timing. The owner decides which saves keep a lasting line.

**warn-line**
- name: Orange warning sentence
- what: `p.lr-warn`, 14px Sunrise Deep text with no box, for "Pre-Form One doesn't apply", "earlier link", and SMS notes.
- where: `app/staff/applicants/[id]/pre-form-one-programme.tsx:41`, `pre-form-one-tick-section.tsx:30`, `group-invitation-section.tsx:33`, `result-release-send.tsx:153,201`.
- styles: `lead.css:59` (1 line).
- nearest: `note` (tone `wait`).
- verdict: use-kit. `Note tone="wait"`.
- size: S.
- risk: none known.

**card-heading-action**
- name: Card title with one action on the right
- what: The card's h2 in the Card title style with a TextLink or link (Edit, Open School fee, Full history) at the right of the title row, 28px tall.
- where: defined `app/staff/applicants/[id]/lead-card.tsx:13` (`CardHeading`); used `overview-panels.tsx:131,147,199`, `lead-editors.tsx:164,335`, `reopen/lead-summary.tsx:23,27`. Also `sg-head` `sibling-group.tsx:123` (32px title row).
- styles: `lead.css:22`, `lead.css:88-89` (3 lines).
- nearest: `cards-chips` (`Card` takes `title` and `caption`, no action).
- verdict: variant. Give `Card` an `action` prop beside its title.
- size: S.
- risk: ids such as `lead-student` are anchor targets and `aria-labelledby`; keep `titleId`.

**hand-made-card**
- name: Record panels drawn as `kit-card` divs and sections
- what: Every record panel is a `<section class="lr-card">` with its own `<h2 class="kit-card-title">`, set inside a `div` with the string `LEAD_CARD = "kit-card lr-card"`. `.lr-card:empty` hides a panel that renders nothing. The Card component is not used.
- where: `app/staff/applicants/[id]/lead-card.tsx:10` (`LEAD_CARD`), `page.tsx:96`, `next-step-card.tsx:51`, `closed-lead-banner.tsx:15`, `reopen/lead-summary.tsx:22,26`; titled sections at `discount-section.tsx:36`, `family-section.tsx:24`, `follow-up-section.tsx:47`, `group-invitation-section.tsx:22`, `interview-section.tsx:54`, `pre-form-one-tick-section.tsx:18`, `re-application-section.tsx:19`, `reopening-section.tsx:49`, `reopened-note.tsx:20`, `referral-section.tsx:28`, `school-fee-section.tsx:87`, `overview-panels.tsx:130,146,198`, `lead-editors.tsx:163,334`, `sibling-group.tsx:122`. `lr-card` is also used as a plain column on inner divs: `prior-sibling.tsx:65`, `interview-result.tsx:70`, `interview-fee.tsx:44`, `referral-editor.tsx:57`, `result-release-send.tsx:125,184`, `group-invitation-send.tsx:55,107`. `re-applications/[id]/page.tsx:176` builds a card's h2 by hand to avoid a second region.
- styles: `lead.css:20-21` (2 lines); `kit.css` `.kit-card`.
- nearest: `cards-chips` (`Card`), `bento` (README: an empty card takes no place in a Bento).
- verdict: use-kit. `Card` with `title` and `titleId`; inner columns get a layout class of their own, not `lr-card`.
- size: M. 25 places, mostly server components.
- risk: `lr-card:empty` hiding depends on the wrapper being empty. Check the Bento's own empty-card rule before relying on it. Anchors `#lead-follow-ups` and `#lead-next-step` are linked from Follow-ups and the next step.

**card-sub-heading**
- name: Sub-heading inside a card (Exo italic 15px indigo)
- what: An h3 or h4 for a part of a card ("Payments", "Contacts", "Earlier requests", "If you grant it"). `lr-sub` repeats `kit-sec-title` exactly (italic 800 15px/1.3 indigo). `fe-pvh` is a 14px copy. The kit class is also borrowed raw.
- where: `lr-sub`: `app/staff/applicants/[id]/closure-details.tsx:20,22`, `discount-section.tsx:80`, `earlier-interviews.tsx:13`, `follow-up-section.tsx:115,175`, `reopening-section.tsx:68`, `result-release-section.tsx:28`, `school-fee-section.tsx:176`, `sibling-group.tsx:505`; `fe-pvh` `fee-edit.tsx:211`; raw `kit-sec-title`: `sibling-group.tsx:125`, `app/staff/follow-ups/page.tsx:68,76`.
- styles: `lead.css:37`, `lead.css:127` (2 lines).
- nearest: `sections-kv` (`Section`).
- verdict: use-kit. `Section` (its title and Mist line), which also replaces `card-part` below.
- size: S.
- risk: `Section` adds 14px padding and a top line; in a sheet body it draws a bottom line instead (`kit.css:525`). Check each place.

**card-part**
- name: A later part of a card below a Mist line
- what: A column with 14px top padding and a 1px Lavender Mist top line ("A later part of a card", comment at `lead.css:52`).
- where: `lr-part`: `app/staff/applicants/[id]/follow-up-section.tsx:114,174`, `result-release-section.tsx:27`, `school-fee-section.tsx:175`, `referral-section.tsx:99`, `discount-section.tsx:79`, `reopening-section.tsx:67`; `sg-part` `sibling-group.tsx:504`; Tailwind copy `discount-section.tsx:50` (`border-b border-gf-mist pb-4`).
- styles: `lead.css:53`, `lead.css:104-105` (3 lines).
- nearest: `sections-kv` (`Section`).
- verdict: use-kit. `Section`.
- size: S.
- risk: as above.

**inset-box**
- name: Outlined box inside a card (and its waiting tint)
- what: A 20px-cornered box with a 1.5px Indigo Line and 14×16 padding, holding one item: the current interview, an earlier interview, the Pre-Form One programme, Register for interview, a Family step. `lr-wait` turns it into the wait note's tint (unconfirmed Family match). `fe-pv` (18px corners, 0.75px line) and `sg-list` (boxed list) are near copies.
- where: `app/staff/applicants/[id]/interview-section.tsx:98`, `earlier-interviews.tsx:32`, `pre-form-one-programme.tsx:30`, `pre-form-one-tick-section.tsx:27`, `register-interview.tsx:45`, `family-panel.tsx:54` (`lr-wait`), `family-panel.tsx:109`, `fee-edit.tsx:210` (`fe-pv`).
- styles: `lead.css:48-50`, `lead.css:126` (4 lines). The 1.5px line is thicker than the kit's 0.75px `--gf-stroke`.
- nearest: `cards-chips` (Card), `note`.
- verdict: new-part. An inset box (sub-card) with `tone="wait"`, at the kit's line weight.
- size: M. The prototype must settle the line weight.
- risk: the 1.5px line differs from v38's thin lines, so a kit version will look different. Needs the owner's eye.

**record-header**
- name: The record's header (initials, name, status chips, facts line, actions)
- what: The student's initials in a disc, then the h1 (using `kit-ph-title` outside `PageHeader`), the optional trail, `StatusChip`s and line Tags, "since 3 Nov 2026", a dot-separated facts line (Admission Number · class · year · day/boarding · visited), and History and More on the right. It wraps on a phone. The loading skeleton copies its shape.
- where: `app/staff/applicants/[id]/lead-header.tsx:35-79`; used `page.tsx:64`, `reopen/lead-summary.tsx:17`; skeleton copies `loading.tsx:16-27`, `reopen/loading.tsx:11-19`.
- styles: `lead.css:5-16` (12 lines, `lr-head*`, `lr-since`, `lr-meta`, `lr-number`) plus `.lr-head-title .kit-ph-title { overflow-wrap }` (a kit-class override).
- nearest: `page-header` (`PageHeader`: title, subtitle, actions, count, trail).
- verdict: variant. `PageHeader` with `leading` (an Avatar), `chips` after the title, and a `meta` facts line.
- size: M.
- risk: The trail from Interviews (`from=`) must keep working (`lead-tabs.tsx`). Both loading skeletons must follow the new shape.

**initials-disc**
- name: Solid indigo initials disc, 48px
- what: A 48px solid Rahmah Indigo circle with white Exo 800 italic 16px initials, `aria-hidden`.
- where: `app/staff/applicants/[id]/lead-header.tsx:37`; skeleton `loading.tsx:18`, `reopen/loading.tsx:13`.
- styles: `lead.css:7-10` (4 lines).
- nearest: `avatars` (`Avatar`: sizes 24/32/36/40/56, soft tints only). README: use `Avatar`, not "hand-made initials circles".
- verdict: variant. `Avatar` needs size 48 and a solid indigo tone, or the record uses 56 with a soft tint.
- size: S.
- risk: none.

**next-step-banner**
- name: Next-step card and closed-application banner
- what: A full-width card: title ("Next step: Record the visit") and caption on the left, one Go or Ghost button on the right (Record visit and Mark agreement can open an inline form under it), wrapping on a phone. The closed banner is the same card with its title, closure facts, a quiet line and Request reopening.
- where: `app/staff/applicants/[id]/next-step-card.tsx:47-93`, `closed-lead-banner.tsx:15-22`; `basis-full` on notes and forms so they wrap under it: `mark-agreement.tsx:62`, `record-visit.tsx:62,81,106`.
- styles: `lead.css:23-26` (4 lines, `lr-step`, `lr-closed`) including `.lr-step .kit-card-cap { font-size:14px; color: ink-soft }`, which restyles the kit caption.
- nearest: `cards-chips` (`Card` title + caption), `task-finished`.
- verdict: variant. `Card` with an `actions` slot beside its title and caption, the action row wrapping under it. Also removes the caption override.
- size: M.
- risk: the anchor `#lead-next-step` and the flex-basis wrapping of inline forms.

**text-link-href**
- name: A text link that goes somewhere (and a phone link)
- what: Indigo 600 underlined links drawn by each screen, because the kit's `TextLink` is only a button: `a.lr-link` (14px, own focus ring), `ra-number` and `rq-number` (Admission Number links, tabular), `sg-name` (button or link), `fu-open` (row link, underline on hover), `fu-phone` (`tel:` link, 32px tall), `Link className="kit-link"` borrowing the kit class, and a Tailwind `underline font-semibold` inside a Note.
- where: `lr-link`: `app/staff/applicants/[id]/overview-panels.tsx:151,204`, `family-panel.tsx:203`, `group-invitation-section.tsx:64`, `group-invitation-send.tsx:66`, `result-release-send.tsx:143`, `re-application-section.tsx:29`; `kit-link` raw: `app/staff/applicants/applicants-list.tsx:272`, `app/staff/re-applications/[id]/page.tsx:100`; `ra-number`: `re-applications/re-applications-table.tsx:39`, `re-applications/[id]/page.tsx:64`; `ra-error-link` `re-applications/[id]/apply-field.tsx:56`; `rq-number` `reopenings/requests-table.tsx:37`; `sg-name` `applicants/[id]/sibling-group.tsx:62,66`; `fu-phone` `follow-ups/page.tsx:206`; `lead-editors.tsx:74` (Tailwind).
- styles: `lead.css:41-44` (4), `re-applications.css:12-16` (5), `reopenings.css:2-6` (5), `follow-ups.css:30-34` (5), `lead.css:96` (1). About 20 lines, each with its own focus ring.
- nearest: `button-states` (`TextLink` is `<button>` only; `.kit-link` exists in `kit.css:84`).
- verdict: variant. `TextLink` takes `href` (Next `Link`, or a plain `<a>` for `tel:` and `target=_blank`) with `size="small"` and `numeric`.
- size: S.
- risk: `fu-phone` must stay above the row's stretched link (`z-index`); see follow-up-row.

**kv-hand-made**
- name: Key-value lists written as raw `<dl class="kit-kv">`
- what: Facts written as raw `dt`/`dd` with conditional fragments, a reason line under the key (`dt small`, such as the fee band under Annual fee), a reason under the value (`dd small`, "now TZS …"), and an Edit or Change link inside the value (`lr-answer`).
- where: `app/staff/applicants/[id]/school-fee-section.tsx:101-136`, `pre-form-one-programme.tsx:46-62`, `interview-section.tsx:110-158`, `earlier-interviews.tsx:39-65`, `record-payment.tsx:215-262`, `father-school.tsx:96,245`; `lr-answer` `overview-panels.tsx:66`; `ap-rows dl.kit-kv` `applicants/applicant-sheet.tsx:88`.
- styles: `lead.css:35` (`lr-answer`), `applicants.css:48-49`.
- nearest: `sections-kv` (`KeyValueList`: `reason` under the value, `action` column, `numeric`).
- verdict: variant. `KeyValueList` items take a `keyReason` (a line under the key); then every list above is `KeyValueList`. A value with its Change link uses `action`.
- size: M. Seven lists, some with conditional rows.
- risk: `action` changes the list to the ruled layout (`kit-kv-ruled`), so a list with one Edit gets lines between every row. The father/school rows are a one-row `dl` beside the Student list for that reason.

**kv-key-small-override**
- name: Screen CSS that styles the kit's key-value key
- what: `.kit-kv dt small { display:block; font-size:12.5px; line-height:1.35 }` adds a reason line to the kit list's key from the record's CSS. `applicants.css:49` sets `.ap-rows dl.kit-kv { margin-block:0 }`.
- where: `app/staff/applicants/[id]/lead.css:62`, `app/staff/applicants/applicants.css:49`.
- styles: 2 lines.
- nearest: `sections-kv`.
- verdict: kit-override. Moves into `KeyValueList` (see kv-hand-made).
- size: S.
- risk: `lead.css` is imported by the Interviews sheet too, so the rule reaches that screen.

**inline-edit**
- name: Inline editor on a card (Edit → form → Save / Cancel)
- what: An Edit link (or a ghost button) swaps a card's content, or a row, for a form under a dashed line, with a small Save ("Saving…", pending) and Cancel (`aria-disabled` while saving), an error line, and sometimes a third action ("Not known yet"). `lr-inline` and `fs-form` both draw the kit's dashed line. Three copies of the button row: `FormButtons`, `SaveRow`, inline.
- where: `FormButtons` `app/staff/applicants/[id]/lead-editors.tsx:119`, `SaveRow` `fee-edit.tsx:119`, `EditButton` `lead-editors.tsx:192`; card swaps `lead-editors.tsx:169-185,351-365`; `fs-form` `father-school.tsx:115,265`, `fee-edit.tsx:195,315`; `lr-inline` `record-payment.tsx:211,278`, `interview-result.tsx:126`, `prior-sibling.tsx:93`, `request-discount.tsx:59`, `referral-editor.tsx:154`, `record-visit.tsx:106`; Save/Cancel rows `father-school.tsx:133,350`, `prior-sibling.tsx:122`, `request-discount.tsx:89`, `referral-editor.tsx:194`, `interview-result.tsx:181`, `record-visit.tsx:127`, `record-payment.tsx:263,334`, `family-panel.tsx:180`.
- styles: `lead.css:74-77`, `lead.css:117-121` (9 lines).
- nearest: `side-sheet` (`InlineEditor`: dashed line, small Save and Cancel, focus return; sheets only, no `pending`, no third action, no error slot).
- verdict: variant. `InlineEditor` for cards as well as sheets, with `pending`, `pendingLabel`, extra actions and an error slot, and an Edit trigger that returns focus.
- size: L. About 15 forms, each with its own submit rules, two-step review (record payment) and server outcome shapes.
- risk: `InlineEditor` is itself a `<form>`, and several screens' forms post with `form=` ids or nested parts (FatherNameBoxes, DateField's own submit guard). Focus return differs per form.

**confirm-sheet**
- name: Decision sheet (a question, its consequence, an optional reason, Go/Bad and Cancel)
- what: A centre sheet whose title is the question ("Refuse Juma the discount?"), whose hint is "Admission Number. What happens", with an optional required reason TextArea ("Required." hint, error line), a Go or Bad wide button with a pending label, and Cancel. It cannot close while it saves, and it resets when closed. Some have an empty body (`{null}`).
- where: `app/staff/applicants/[id]/decide-discount.tsx:146-263` (Grant, Refuse, `RefuseReason` at :104, `useRefuseReason` at :79), `decide-reopening.tsx:63-233` (Approve with a retake choice, Reject), `mark-lead.tsx:69-136`, `decline-lead.tsx:102-207` (two steps), `withdraw-reopening.tsx:49-67`, `referral-editor.tsx:96-128` (Clear code), `result-release-send.tsx:159-177` (Send again), `sibling-group.tsx:410-538` (refusing step reuses `RefuseReason`).
- styles: none of its own (kit Sheet + `lr-form`, `lr-field`).
- nearest: `sheet` (`Sheet`).
- verdict: new-part. A `ConfirmSheet` (question, consequence, tone go/bad/warn, optional reason field with its required rule, pending label), built on `Sheet`.
- size: M.
- risk: each action returns its own outcome shape; the part should take an async `onConfirm` returning a refusal sentence. `decline-lead` has a review step and a `?decline=` link that opens it.

**sheet-busy**
- name: A sheet that will not close while it saves
- what: Every saving sheet wraps `onOpenChange` with `if (pending) return` and gives Cancel `aria-disabled={pending}`, so Escape, the backdrop and Close are refused mid-save.
- where: `app/staff/applicants/[id]/decide-discount.tsx:152,209`, `decide-reopening.tsx:72,156`, `decline-lead.tsx:54`, `mark-lead.tsx` (`changeOpen`), `sibling-group.tsx:229,379`, `adjust-payment.tsx:102`, `follow-up-dialogs.tsx` (each form), `app/staff/applicants/export-sheet.tsx:57`, `import-sheet.tsx:111-118`, `father-flow.tsx:149-152`.
- styles: none.
- nearest: `sheet`.
- verdict: variant. `Sheet` takes `busy`: it refuses to close and marks its Close and Cancel `aria-disabled`.
- size: S.
- risk: none known; the behaviour already exists in each screen.

**import-steps**
- name: Steps line in a sheet head (Upload — Review — Done)
- what: A small `ol` in the sheet's chips slot: three words joined by 16px Mist lines, the current step and the past ones indigo 600, `aria-current="step"`.
- where: `app/staff/applicants/import-sheet.tsx:243-253`, used `import-sheet.tsx:192`.
- styles: `applicants.css:41-43` (3 lines, `ap-steps`, `ap-past`, `ap-line`).
- nearest: `step-track` (vertical), `sign-up-steps`, `stepper`.
- verdict: new-part. A compact horizontal step line for a sheet's head.
- size: S.
- risk: none.

**compare-pair**
- name: Two names side by side ("Juma's father" | "Salma's father")
- what: A two-column box with a 1.5px indigo outline and 20px corners, a dashed divider, a 13px label over a 15px bold name in each half, centred.
- where: defined `app/staff/applicants/[id]/sibling-group.tsx:31`; used `sibling-group.tsx:274,490`, `father-flow.tsx:161,219,265`.
- styles: `lead.css:110-114` (5 lines, `sg-cmp`).
- nearest: none (`two-choices` is a choice, not a display).
- verdict: new-part. "Compare pair".
- size: S.
- risk: none.

**sibling-member-list**
- name: Sibling group member rows
- what: A boxed list (0.75px line, 18px corners) of members. Each row: the name (bold for this student; a link or a button that opens the sibling in the sheet), a fee Tag, a 12.5px meta line, the reason sentence, and notes (a wait note turns Sunrise Deep). The current student's row is Lavender Chrome. Swahili lines are italic.
- where: `app/staff/applicants/[id]/sibling-group.tsx:44-86,134`; shown on the record (`overview-panels.tsx` SiblingGroupPanel) and in the Applicants sheet (`app/staff/applicants/applicant-sheet.tsx:118`).
- styles: `lead.css:88-101` (14 lines, `sg-head`, `sg-list`, `sg-m`, `sg-top`, `sg-name`, `sg-meta`, `sg-why`, `sg-note`).
- nearest: `list-row` (`ListRow`: title over caption, trailing chip, `current`, `inset`).
- verdict: variant. `ListRow` with a body under the caption, and a boxed list wrapper; the name as a TextLink.
- size: M.
- risk: the name opens the sibling inside the same sheet (`onOpenMember`) or links to the record; keep both.

**change-preview**
- name: "Before you save" and "If you grant it" preview
- what: A boxed list of the people a change reaches. Each row has the first name and status on the left and the new fee on the right, with "was TZS …" and why, or a quiet "No change". "This student" is indigo. A loading state shows while the preview is worked out, and an error note if it fails. The grant preview is a grid of name, Tag and sentence.
- where: `app/staff/applicants/[id]/fee-edit.tsx:209-251`; `sibling-group.tsx:503-534` (`sg-pv`); the payment review list `record-payment.tsx:208-271` is the same idea as a key-value list.
- styles: `lead.css:106-109` (4 lines, `sg-pv`), `lead.css:125-140` (16 lines, `fe-*`).
- nearest: `sections-kv`, `list-row`.
- verdict: new-part. "Change preview": a list of before → after rows with a heading, loading and error states.
- size: M.
- risk: `e2e/sibling-record.spec.ts:85` selects `.sg-pv`; update the test with the part.

**message-preview**
- name: Fixed message shown before sending
- what: The WhatsApp or SMS text as it will be sent, on Lavender Whisper, 16px corners, Indigo Night 14px, pre-wrap. Capped at `max-h-96` with its own scroll (Tailwind) where long. It is read-only (the wording is fixed).
- where: `app/staff/applicants/[id]/group-invitation-section.tsx:84`, `result-release-section.tsx:65`, `result-release-send.tsx:197`.
- styles: `lead.css:55-58` (4 lines, `lr-quote`), Tailwind `max-h-96 overflow-y-auto`.
- nearest: `message-box` (`MessageBox`: editable, grows, copy button), `code-block`.
- verdict: variant. `MessageBox` with `readOnly`, keeping its copy button.
- size: S.
- risk: DESIGN.md says a MessageBox never scrolls inside a sheet; these previews scroll inside a card.

**copy-action**
- name: Copy to clipboard with a "Copied" line
- what: A ghost button ("Copy number", "Copy text") that writes to the clipboard, switches its icon to a check and says "Copied" or "Could not copy. Select it and copy by hand." in a polite live span. The group invitation copies, then records.
- where: `app/staff/applicants/[id]/result-release-send.tsx:209-231` (`CopyButton`, used :192,:203), `group-invitation-send.tsx:83-121` (`CopyGroupInvitation`).
- styles: Tailwind `inline-flex items-center gap-2`.
- nearest: `code-chip`, `code-block`, `message-box`. Each copies inside, with a toast and select-on-fail, but none exports the copy.
- verdict: behaviour. A kit `useCopy` (toast, select-on-fail), plus `MessageBox` readOnly for the text.
- size: S.
- risk: the kit's copy confirms with a toast, not an inline line; the words change.

**whatsapp-handoff**
- name: Open WhatsApp in a new tab, with the blocked-tab fallback
- what: Records the send, opens `wa.me` in a new tab, and if the browser blocks the tab, shows "open WhatsApp" as a link in the saved line.
- where: `app/staff/applicants/[id]/result-release-send.tsx:124-157`, `group-invitation-send.tsx:54-78`.
- styles: uses `lr-saved`, `lr-link`.
- nearest: none.
- verdict: behaviour. One kit helper (open-or-link) with its message.
- size: S.
- risk: the popup must open in the click's own task, or browsers block it. Timing.

**request-block**
- name: A waiting request (discount, reopening)
- what: A group: a wait Tag ("Waiting") with what was asked, a hint line (who, when, waiting for whom), the note in pre-line, then actions (Grant/Refuse, Approve/Reject, Withdraw).
- where: `app/staff/applicants/[id]/discount-section.tsx:94-109`, `reopening-section.tsx:82-114`.
- styles: Tailwind `flex flex-col gap-2`, `flex flex-wrap items-center gap-x-3 gap-y-1`, `lr-text`, `lr-hint`, `lr-pre`.
- nearest: `list-row`, `note`.
- verdict: new-part. A "Request" block with its state Tag, meta, note and actions.
- size: S.
- risk: none.

**dated-entry-lists**
- name: Hand-made lists of dated entries on the record
- what: `ol`/`ul.lr-list` with Mist lines between items, each item a column of strong, hint and pre-line spans: Recent activity (a 96px date column and "actor summary"), Decided discount requests, Earlier reopening requests, Contacts (method by whom, planned for, when, comment, outcome), Earlier dates (struck-through date "moved to …"), Re-applications.
- where: `app/staff/applicants/[id]/overview-panels.tsx:214-225`, `discount-section.tsx:81,111-128`, `reopening-section.tsx:69,139-161`, `follow-up-section.tsx:118,239-293` (true lines `:118` and `:176` per grep), `follow-up-section.tsx:297-320`, `re-application-section.tsx:26-39`.
- styles: `lead.css:65-69` (5 lines, `lr-list`) plus Tailwind columns.
- nearest: `timeline` (README: `Timeline` "not a hand-made list of dated entries"); History already uses it (`history/page.tsx:109`).
- verdict: use-kit. `Timeline` (title, meta who and when, children), with `tone` for granted, refused and waiting.
- size: M.
- risk: Timeline draws a dot and line rail; the owner sees a visible change on the Overview's Recent activity.

**payment-row**
- name: Payment row (type and tags, paid date, amount, Adjust)
- what: Left: the payment type, then Void (bad) or Adjusted (line) tags, then a hint ("Paid 3 Nov. Recorded by …"). Right: the amount in tabular bold, struck through and quiet when void, with the Adjust button and its saved line under it. Under the row: the change trail (see change-trail).
- where: `app/staff/applicants/[id]/payment-list.tsx:31-94`, used `school-fee-section.tsx:184`.
- styles: Tailwind (`flex items-start justify-between gap-4`, `flex shrink-0 flex-col items-end gap-1`, `text-right`, `line-through`), `lr-strong`, `lr-num`, `lr-quiet`.
- nearest: `list-row`, `table`.
- verdict: new-part. A money row (title with tags, caption, amount at the end with its action, a void state).
- size: M.
- risk: none known.

**change-trail**
- name: Trail of changes under an entry
- what: An indented list with a 1.5px Mist line on its left, 12.5px quiet: "Original entry: …", each adjustment, or "Field: old → new" with the new value in Ink.
- where: `app/staff/applicants/[id]/payment-list.tsx:75-88`, `history/page.tsx:123-130` (inside Timeline children).
- styles: `lead.css:70` (1 line, `lr-trail`), `history.css:4-6` (3 lines).
- nearest: `timeline` (children are free).
- verdict: variant. `Timeline` items take `changes` (label, from, to), drawn by the kit.
- size: S.
- risk: History's unit or e2e tests may read the arrow text.

**key-figure**
- name: A big figure with its label and tag (S/N, a date, a code)
- what: A quiet label, then a large tabular value (24px or `text-2xl` for the interview S/N, `text-lg` for the follow-up date and the referral code), then a short line or a Tag beside it, wrapping on a phone.
- where: `app/staff/applicants/[id]/interview-section.tsx:99-105`, `app/staff/interviews/interview-sheet.tsx:160-164`, `app/staff/applicants/[id]/follow-up-section.tsx:222-228`, `referral-section.tsx:63-68`.
- styles: `interviews.css:30-31` (2 lines, `iv-sn-big`), Tailwind `text-2xl`, `text-lg` with `lr-num lr-strong`.
- nearest: `stat-card` (a whole card), `code-chip` (for the referral code, with copy).
- verdict: new-part. A "Key figure" line; the referral code could use `CodeChip` instead.
- size: S.
- risk: none.

**code-field**
- name: Referral code typed into a plain field
- what: A compact Field forced to uppercase (`max-w-48 uppercase`, `autoCapitalize`) with a live status line under it naming the agent ("Checking…", agent's name, "No agent has this code") and a reminder sentence.
- where: `app/staff/applicants/[id]/referral-editor.tsx:160-192`.
- styles: Tailwind on the kit field; `lr-text`/`lr-error`/`lr-quiet` for the status line.
- nearest: `names-codes` (`CodeBox`, `AgentCodeBox`; README: "not a code field without the hyphen").
- verdict: use-kit. `CodeBox` or `AgentCodeBox` with its status line as a hint (see debounced-lookup).
- size: S.
- risk: `formatCode` rules (Promo hyphen caveat in memory) must match what the lookup accepts.

**debounced-lookup**
- name: Look up as the person types
- what: `useCodeLookup` waits `LOOKUP_DELAY_MS` after the last letter, asks the server, keeps only the answer for the latest text, and reports empty, checking, found, none or unavailable.
- where: `app/staff/applicants/[id]/referral-editor.tsx:209-231`.
- styles: none.
- nearest: `type-ahead` (local lists only).
- verdict: behaviour. A kit hook for a server lookup with "latest wins" (see latest-request-wins).
- size: S.
- risk: check-in and the agents' pages may have their own copy.

**note-title**
- name: Note with a bold first sentence
- what: `<Note><span><b>Title.</b> text</span></Note>` and a multi-line body (`ap-lines`, `<span class="block">` lines).
- where: `app/staff/applicants/[id]/seat-card.tsx:30-35,49-53`, `record-payment.tsx:111-121`, `gender-sheet.tsx:158-162`, `sibling-group.tsx:141-144,486-488`, `follow-up-section.tsx:186-188`, `father-flow.tsx:224-231`; `app/staff/applicants/import-sheet.tsx:226-231,327-331` (`ap-lines`).
- styles: `applicants.css:38` (`ap-lines`).
- nearest: `note`.
- verdict: variant. `Note` takes `title`, and its body can hold lines.
- size: S.
- risk: none.

**note-action**
- name: Note with an action inside
- what: A bad note whose body holds a small ghost "Reload the page" button.
- where: `app/staff/applicants/[id]/follow-up-dialogs.tsx:425-433`.
- styles: Tailwind `flex flex-col items-start gap-2`.
- nearest: `note`.
- verdict: variant. `Note` takes `action`.
- size: S.
- risk: none.

**affected-records-list**
- name: The children a change also reaches
- what: A sentence, then a bulleted list of children with their Admission Numbers in tabular figures, sometimes with a quiet note. Used to confirm a Family step and in the shared-contact warning. Re-applications says the same in a sentence.
- where: `app/staff/applicants/[id]/family-panel.tsx:135-190` (`SettleStep`), `lead-editors.tsx:486-500`, `app/staff/re-applications/[id]/page.tsx:219-230`.
- styles: `lead.css:71` (`lr-bullets`), Tailwind `mt-2`.
- nearest: `note`, `list-row`.
- verdict: new-part. An "affected records" list for confirmations.
- size: S.
- risk: none.

**checkbox-value-line**
- name: A chosen value under a tick box
- what: A 14.5px Ink line set 34px in, under a Checkbox label ("JUMA ALI, STD 4"), with an Edit button to the right of the row.
- where: `app/staff/applicants/[id]/prior-sibling.tsx:66-88`.
- styles: `lead.css:84` (`lr-tick-value`), Tailwind `flex items-start gap-2 text-sm`.
- nearest: `form-parts` (`Checkbox` with `label` and `hint`).
- verdict: variant. `Checkbox` takes `value` (a line under the label) and an end `action`.
- size: S.
- risk: none.

**region-chip-finder**
- name: Region finder (a field, then six region chips)
- what: A compact field filters the regions and shows the first six as ChipButtons, keeping the chosen one; "No region by that name." when nothing matches.
- where: `app/staff/applicants/[id]/father-school.tsx:294-316`.
- styles: `lr-hint`.
- nearest: `type-ahead` ("Type-ahead list: region and country"), which the same form already uses for the country (`father-school.tsx:327`).
- verdict: use-kit. `TypeAheadField` for the region too.
- size: S.
- risk: check-in's previous-school question may draw the same chips; keep both the same.

**guided-icon-on-staff**
- name: The guided form's one-colour icon on a staff screen
- what: `Icon as GuidedIcon` from `@/components/guided-form` ("globe", small) drawn as the country field's lead. That icon is the Admission form's one-colour drawing, not the staff two-colour set 1.
- where: `app/staff/applicants/[id]/father-school.tsx:5,339`.
- styles: none.
- nearest: `icons` (`Icon` from `@/components/icons`).
- verdict: old-part. Use `Icon` from `@/components/icons`.
- size: S.
- risk: `TypeAheadField`'s `lead` slot may expect the form icon's size; check.

**field-width-tailwind**
- name: Kit fields narrowed with Tailwind
- what: `className="max-w-48"` (amount, payment date), `max-w-32` (score) and `max-w-48 uppercase` (code) on kit `Field` and `DateField`.
- where: `app/staff/applicants/[id]/record-payment.tsx:311,326`, `adjust-payment.tsx:271,286`, `interview-result.tsx:173`, `referral-editor.tsx:175`.
- styles: Tailwind on kit parts.
- nearest: `fields`, `form-parts`.
- verdict: kit-override. Give `Field` and `DateField` a `width` (short, number, money).
- size: S.
- risk: none.

**pick-to-advance**
- name: Pick an answer and move on
- what: Choosing a ChoiceTiles row locks the choice, waits 240ms so the pick shows, then closes the sheet and saves. The gender sheet guards late answers with a counter.
- where: `app/staff/applicants/[id]/father-flow.tsx:19,183-192`; `gender-sheet.tsx:42-60`.
- styles: none.
- nearest: `guided-form` (folds on answer).
- verdict: behaviour. A kit hook or `ChoiceTiles` option that answers on pick.
- size: S.
- risk: timing; the timer is cleared on unmount (`father-flow.tsx:82-87`).

**sheet-steps**
- name: Steps inside one sheet, with Back
- what: One sheet whose body and foot swap: choose → confirm (Decline), review → refusing (Sibling review), upload → review → done (Import). Back returns to the earlier step and puts focus on the button that left it.
- where: `app/staff/applicants/[id]/decline-lead.tsx:42,102-207`, `sibling-group.tsx:410-470`, `app/staff/applicants/import-sheet.tsx:48-64,186-238`.
- styles: none.
- nearest: `sheet`.
- verdict: behaviour. `Sheet` steps (or `ConfirmSheet` with a review step), with focus moving to each step's title.
- size: M.
- risk: focus and `aria` on each step.

**fresh-form-per-open**
- name: A fresh form, and a fresh request id, each time a sheet opens
- what: State resets when a sheet opens (`if (open !== shown)`), forms remount with `key={opening}`, and each attempt gets a `crypto.randomUUID()` request id so a retried save is not counted twice (`sentRef` keeps it while the input is unchanged).
- where: `app/staff/applicants/[id]/sibling-group.tsx:213-227,355-364`, `follow-up-dialogs.tsx:98-111`, `adjust-payment.tsx:99-101,181-183`, `record-payment.tsx:171`, `fee-edit.tsx:153-154`.
- styles: none.
- nearest: `sheet` (README: "remount it with a `key` to start a form afresh").
- verdict: behaviour. A kit hook for an idempotent request id per attempt.
- size: S.
- risk: the server dedupes on the id; changing when it renews changes what counts as a retry.

**save-with-lost-fallback**
- name: Save with a "could not be confirmed" fallback
- what: Each form wraps its server action in `startTransition`, catches a thrown request and turns it into a refusal ("The change could not be confirmed. Check your connection, reload the page and see whether it was saved."), then either closes or shows the refusal. About 20 copies.
- where: `app/staff/applicants/[id]/lead-editors.tsx:29-58` (`useCorrection`), `decide-discount.tsx:13-16,51-76`, `decide-reopening.tsx:42-61`, `decline-lead.tsx:15-18,81-95`, `father-school.tsx:25,209-223`, `father-flow.tsx:18,130-142`, `sibling-group.tsx:23,238-250,384-401`, `fee-edit.tsx:24,180-189`, `record-payment.tsx:168-193`, `adjust-payment.tsx:184-192`, `interview-result.tsx:103-121`, `group-invitation-send.tsx:96-102`, `app/staff/applicants/import-sheet.tsx:131-142,147-170`, `app/staff/applicants/applicants-list.tsx:135-147`.
- styles: none.
- nearest: none.
- verdict: behaviour. A kit `useSave` (pending, refusal, lost-request sentence).
- size: M.
- risk: each action's outcome type differs (`field`, `href` for a duplicate, `changed` rows); the hook must stay generic.

**open-with-today**
- name: "Opening…" before a form opens
- what: Record payment, Record result, Record visit and the follow-up dialogs first read today's Tanzania date (or the later of the page's and now) so `max` is right, showing "Opening…" on the button and a "could not open" note on failure.
- where: `app/staff/applicants/[id]/record-payment.tsx:96-108`, `interview-result.tsx:69-80`, `record-visit.tsx:64-86`, `follow-up-dialogs.tsx:31-36`, `adjust-payment.tsx:90`.
- styles: none.
- nearest: none.
- verdict: behaviour. One helper or hook.
- size: S.
- risk: midnight in Dar es Salaam; tests with fixed dates.

**focus-handling**
- name: Focus moves the screens do by hand
- what: Record visit's button takes focus back after Cancel (`refocus` ref); the visit date takes focus on open; the Import Done title takes focus; Sibling review's Back puts focus on Refuse in the next frame.
- where: `app/staff/applicants/[id]/record-visit.tsx:54,71-76,99-100`, `app/staff/applicants/import-sheet.tsx:375-379`, `app/staff/applicants/[id]/sibling-group.tsx:433`.
- styles: none.
- nearest: `side-sheet` (`InlineEditor` returns focus in a sheet), `guided-form` (`finished` focuses its title).
- verdict: behaviour. Comes with the inline-edit variant and Sheet steps.
- size: S.
- risk: none.

**latest-request-wins**
- name: Only the latest answer counts
- what: A counter or a `live`/`gone` flag drops a slow answer when a newer one was asked: opening a row in the Applicants sheet, the interview sheet's loader, the fee-edit and grant previews, the gender sheet's reads.
- where: `app/staff/applicants/applicants-list.tsx:133-162`, `app/staff/interviews/interview-sheet.tsx:45-60`, `app/staff/applicants/[id]/fee-edit.tsx:160-170`, `sibling-group.tsx:367-377`, `gender-sheet.tsx:46-56`.
- styles: none.
- nearest: none.
- verdict: behaviour. One hook, shared with debounced-lookup.
- size: S.
- risk: none.

**sheet-keeps-content**
- name: A side sheet keeps its row while it slides out
- what: The row stays in state after close (`shown`) so the sheet's words do not vanish mid-slide.
- where: `app/staff/interviews/interview-sheet.tsx:37-38,62`, `app/staff/applicants/applicants-list.tsx:131-132,322-329`.
- styles: none.
- nearest: `side-sheet` (README: "Keep the sheet mounted and drive `open`").
- verdict: behaviour. A `useSheetRecord` helper or a `Sheet` prop.
- size: S.
- risk: none.

**sheet-loading-skeleton**
- name: Hand-made loading inside the Interviews sheet
- what: Three SkeletonBlocks in an `aria-busy` column while the interview loads. The Applicants sheet shows `LoadingState` for the same moment.
- where: `app/staff/interviews/interview-sheet.tsx:95-99`; compare `app/staff/applicants/applicant-sheet.tsx:74`.
- styles: `interviews.css:29` (1 line).
- nearest: `loading-state`, `skeleton`.
- verdict: use-kit. One way for a sheet that loads: `LoadingState` (or a kit sheet skeleton).
- size: S.
- risk: none.

**file-download**
- name: Download a file from the page
- what: Builds a Blob (with a BOM for CSV), clicks a temporary link, revokes the URL. Export fetches the route, checks `Content-Type`, reads `Content-Disposition` and `X-Row-Count`.
- where: `app/staff/applicants/import-sheet.tsx:89-98` (template, skipped rows), `app/staff/applicants/export-sheet.tsx:97-131`.
- styles: none.
- nearest: none.
- verdict: behaviour. A kit `downloadFile` helper.
- size: S.
- risk: the export must say Exported only after the file arrived (audit).

**display-formatters**
- name: Date, money and phone formatting for display
- what: Five copies of `Intl.DateTimeFormat("en-GB", …, "Africa/Dar_es_Salaam")`, four money helpers (`tzs` ×2, `formatTzs`, `formatShillings`), two phone formatters (`spacedPhone`, `displayPhone`), and `dayOf`, `when`, `formatContactTime`.
- where: `app/staff/applicants/page.tsx:32`, `app/staff/applicants/import-sheet.tsx:66`, `app/staff/applicants/[id]/payment-list.tsx:12`, `history/page.tsx:23`, `follow-up-record-format.ts:9`; `interview-outcome.ts:98`, `referral-outcome.ts:8`, `fee-edit.tsx:25`, `app/staff/fees/format.ts:11` (imported by 7 files); `result-release-outcome.ts:59`, `app/staff/re-applications/format.ts:25,36` (`displayPhone` used by `app/staff/follow-ups/page.tsx:207`); `reopening-outcome.ts:36`.
- styles: none.
- nearest: none in the kit (`lib/school-calendar` `formatDate` is shared outside it).
- verdict: behaviour. One display-format module the kit parts and screens share.
- size: M.
- risk: unit tests assert exact strings ("TZS 1,200,000", "3 Nov 2026, 14:05"). The `tzs` copies may differ in rounding.

**lead-chips**
- name: A lead's status chip with its closure chip and line tags
- what: `StatusChip` for the status, a second `StatusChip` for Inactive or Archived, then line Tags (Initially declined, Returning family, Imported, Unconfirmed), in a wrapping row with 4–6px gaps that every screen redefines.
- where: `app/staff/applicants/applicants-list.tsx:178-186`, `applicant-sheet.tsx:49-56`, `app/staff/applicants/[id]/lead-header.tsx:44-54`, `family-panel.tsx:211-218`, `app/staff/re-applications/lead-badges.tsx:7-14`, `app/staff/reopenings/requests-table.tsx:58-61`, `app/staff/interviews/interview-sheet.tsx:77`.
- styles: `applicants.css:22` (`ap-chips`), `re-applications.css:8` (`ra-chips`), `reopenings.css:8` (`rq-chips`), `interviews.css:28` (`iv-chips`), Tailwind `flex flex-wrap gap-1` (4 copies of one rule).
- nearest: `chips` (`StatusChip`, `Tag`).
- verdict: variant. `StatusChip` takes the closure (or a `LeadChips` part), with a chip row for the gaps.
- size: S.
- risk: none.

**result-tag**
- name: Interview result chip
- what: A Tag mapping Passed→ok, Conditional→wait, Failed→bad. It is the one place the result is styled, but it lives in a screen folder and the record imports it from there.
- where: `app/staff/interviews/result-tag.tsx:9-11`; used `interviews-board.tsx:257`, `interview-sheet.tsx:78,141,193`, `app/staff/applicants/[id]/interview-section.tsx:135`.
- styles: none.
- nearest: `chips`.
- verdict: variant. Move it next to `StatusChip` (as `StatusChip`'s rule says, one place styles it).
- size: S.
- risk: none.

**quiet-empty-line**
- name: "Nothing yet" as a quiet line
- what: A 14px quiet sentence where a list is empty: "No changes yet." (no kit picture fits, per the comment), "No payments recorded yet.", "No follow-up scheduled.", "No referral code.", "No invitation sent yet.", "No other children are in this Family.", "No Staff child or Qualified orphan discount requested.".
- where: `app/staff/applicants/[id]/history/page.tsx:104-106`, `overview-panels.tsx:212`, `school-fee-section.tsx:182`, `follow-up-section.tsx:193`, `referral-section.tsx:57`, `group-invitation-section.tsx:36`, `family-panel.tsx:103`, `discount-section.tsx:73`, `interview-section.tsx:70`; `app/staff/applicants/applicant-sheet.tsx:178`.
- styles: `lr-quiet`, `ap-quiet`.
- nearest: `empty-state` (`EmptyState`, with pictures search, done, inbox, oops).
- verdict: variant. `EmptyState` with a `size="inline"` (no picture) for empty parts inside a card, or a new picture for "nothing yet".
- size: S.
- risk: owner choice on pictures.

**more-actions-menu**
- name: More menu with stacked action buttons
- what: A narrow Popover titled "More actions" holding full-width ghost Buttons (Request reopening, Mark inactive, Archive, Decline) in a Tailwind column, each closing the popover and opening a sheet.
- where: `app/staff/applicants/[id]/lead-more-menu.tsx:47-83`.
- styles: Tailwind `flex flex-col gap-2`.
- nearest: `popover` (rows are `ListRow`s in the bell; the account menu uses one ghost button).
- verdict: variant. `Popover` with an action list (menu rows, with a `bad` tone for Decline).
- size: S.
- risk: `?decline=` opens Decline straight away (`lead-more-menu.tsx:36-37`).

**tick-saves-at-once**
- name: Tick boxes that save the moment they change
- what: Pre-Form One and "Has a sibling already at Al-Rahmah" save on tick, disabled while saving, with a refusal note.
- where: `app/staff/applicants/[id]/pre-form-one-tick.tsx:46-60`, `prior-sibling.tsx:66-91`.
- styles: Tailwind.
- nearest: `form-parts` (README: "A tick box is saved with its form; a switch takes effect at once, with no Save button").
- verdict: use-kit. `Switch`. Pre-Form One's tick opens a form, so the owner decides.
- size: S.
- risk: a product and wording decision; tests click the checkbox by role.

**actions-row**
- name: Row of small buttons (layout)
- what: `lr-acts`, a wrapping flex row with a 10px gap, and `fs-acts` centred. Written 19 times, plus Tailwind rows.
- where: `lr-acts` 19 uses under `app/staff/applicants/[id]/` (for example `decide-discount.tsx:40`, `decide-reopening.tsx:35`, `family-panel.tsx:90,180`, `fee-edit.tsx:85`, `sibling-group.tsx:146,156`, `follow-up-dialogs.tsx:75`, `record-payment.tsx:98,263,334`); `iv-acts` `app/staff/interviews/interviews-board.tsx:396`; `ra-act` `app/staff/re-applications/[id]/mark-reviewed.tsx:38`, `page.tsx:119`.
- styles: `lead.css:81,119`, `interviews.css:15`, `re-applications.css:24`.
- nearest: `buttons`.
- verdict: layout-part. A kit actions row (start, centre), the same in cards, inline editors and empty states.
- size: S.
- risk: none.

**page-stack**
- name: Column stacks with gaps (layout)
- what: The same flex column with a different gap per screen: `lr-page` 24, `ap-page` 16, `iv-stack` 14, `ra-stack` 14/12, `fu-stack` 18, `lr-form` 16, `ap-form` 18, `sg-col` 14, `lr-card` 14, `fs-row` 12, and Tailwind `flex flex-col gap-1…4` (20 more).
- where: `app/staff/applicants/[id]/lead.css:19-20,74,102,117`, `applicants.css:4,29`, `interviews.css:2`, `re-applications.css:2-3`, `follow-ups.css:2`; Tailwind columns listed in the class map (for example `discount-section.tsx:43`, `follow-up-section.tsx:54`, `referral-section.tsx:35`, `reopening-section.tsx:56`, `family-panel.tsx:52`).
- styles: about 12 lines plus Tailwind.
- nearest: `bento` (grid only).
- verdict: layout-part. A `Stack` with the page and card gaps from DESIGN.md (24 between cards).
- size: S.
- risk: changing gaps changes the look slightly; the owner notices.

**page-skeleton**
- name: Loading pages drawn by hand (layout)
- what: Each `loading.tsx` builds the header (200×32 title, a subtitle bar) and a card from SkeletonBlocks with inline `style` flex columns. Interviews' skeleton still draws four rows of filter pills that the page no longer has.
- where: `app/staff/applicants/loading.tsx:4-11`, `app/staff/interviews/loading.tsx:8-23`, `app/staff/follow-ups/loading.tsx:4-12`, `app/staff/re-applications/loading.tsx:5-14`, `app/staff/re-applications/[id]/loading.tsx:6-15`, `app/staff/reopenings/loading.tsx:5-12`, `app/staff/applicants/[id]/loading.tsx:14-40`, `history/loading.tsx:10-19`, `reopen/loading.tsx:9-27`.
- styles: inline styles, Tailwind.
- nearest: `skeleton` (`SkeletonBlock`).
- verdict: layout-part. A kit page skeleton (header, toolbar, card, table) the loading files compose.
- size: S.
- risk: none.

### Applicants list (`app/staff/applicants/page.tsx`, `applicants-list.tsx`, `applicant-sheet.tsx`, `export-sheet.tsx`, `import-sheet.tsx`)

**filter-line**
- name: What the list is filtered by, with Clear
- what: A line under the tools saying what is on, with a Clear link. Applicants draws a line Tag ("Search: Juma", an import, a Sibling follow-up list) that wraps long text, then a `kit-link` Clear. Interviews writes "Filtered by **Class 1, Passed**" in 13.5px Ink Soft, then "Clear filters". DESIGN.md (Filter button with groups) names this line, but the kit has no part.
- where: `app/staff/applicants/applicants-list.tsx:226-231,267-276`, `app/staff/interviews/interviews-board.tsx:169-175,361-366`.
- styles: `applicants.css:11-12` (2 lines), `interviews.css:13-14` (2 lines).
- nearest: `filter-groups`, `list-toolbar`.
- verdict: new-part. "Filter line" (the facts on, Clear filters), used under `StickyTools`.
- size: S.
- risk: applicants' Clear is a link (server list); interviews' is a button (client list). The part needs both.

**tag-wrap-override**
- name: A Tag made to wrap
- what: `.ap-chip { max-width:100%; white-space:normal; overflow-wrap:anywhere; height:auto; min-height:24px }` changes the kit chip's size so a long import name wraps.
- where: `app/staff/applicants/applicants.css:12`, used `applicants-list.tsx:269`.
- styles: 1 line.
- nearest: `chips` (`Tag`).
- verdict: kit-override. Goes away with filter-line; otherwise `Tag` needs a `wrap` option.
- size: S.
- risk: none.

**list-count**
- name: The count over a list and the page numbers under it, apart
- what: "142 applicants" or "3 matches" as a 13px quiet line above the table (`aria-live`), and Pagination below with its own margin. Re-applications does the same. Interviews uses the kit's `ListFoot` for this.
- where: `app/staff/applicants/applicants-list.tsx:279-283,311-320`, `app/staff/re-applications/page.tsx:83-85,94-102`; Pagination margins `applicants.css:24`, `follow-ups.css:8` (`fu-pages`).
- styles: `applicants.css:14,24`, `re-applications.css:5`, `follow-ups.css:8`.
- nearest: `list-foot` (`ListFoot`, `RowsChip`).
- verdict: use-kit. `ListFoot`.
- size: S.
- risk: the server-paged lists have no rows-per-page choice; `ListFoot` takes the summary without `RowsChip`.

**toolbar-row**
- name: The row of list tools (layout)
- what: A wrapping row of tools above a list. Applicants: FilterPills, two Selects at least 200px wide, the filter chip. Interviews: the search taking the room left, the year Select fitting its words, the Class chip picker, the date choice and Filter, the search on its own line on a phone. Re-applications: one ghost button in a `nav`.
- where: `app/staff/applicants/applicants-list.tsx:238-277`, `app/staff/interviews/interviews-board.tsx:324-359`, `app/staff/re-applications/page.tsx:37-41`.
- styles: `applicants.css:7-10` (4 lines), `interviews.css:6-11` (6 lines), `re-applications.css:4`.
- nearest: `list-toolbar` (DESIGN.md gives its order and phone rule; the kit has `StickyTools` but no row).
- verdict: layout-part. A `ListToolbar` row with the search's flex and the phone line, inside `StickyTools`.
- size: S.
- risk: `StickyTools` measures its height for the sticky table.

**toolbar-overrides**
- name: Screen CSS that resizes kit tools
- what: `.ap-tools .kit-tools { margin-bottom:0 }` (FilterPills' own margin), `.ap-selects > * { min-width:200px }` (Select width), `.iv-toolbar .iv-year { flex:none; width:auto; gap:8px; padding-right:12px }` (the Select pill's inner gap and padding, so it fits its words).
- where: `app/staff/applicants/applicants.css:8,10`, `app/staff/interviews/interviews.css:8`; used `applicants-list.tsx:239-262`, `interviews-board.tsx:332-339`.
- styles: 3 lines.
- nearest: `filter-pills`, `list-toolbar` (`Select` with `prefix`).
- verdict: kit-override. `Select` needs `fit` (as wide as its words), and `FilterPills` should not carry a margin of its own.
- size: S.
- risk: other screens that rely on `kit-tools`' 14px margin.

**two-line-cell**
- name: A table cell with a name over a caption (and tags)
- what: The Student cell: the name in 600 with the Admission Number in 12.5px quiet under it. In Interviews it adds a closed Tag on the name's line and Highlight marks, and goes Ink Soft when closed. The kit table already makes `b` bold block and `small` quiet in cells (`kit.css:367-368`), which Reopenings uses, but Applicants and Interviews redraw it. Cells with a reason line under a Tag (`ap-reason`), "Typed as …" (`ra-sub`) and "Reviewed by" use the same idea.
- where: `app/staff/applicants/applicants-list.tsx:168-171`, `app/staff/interviews/interviews-board.tsx:218-232`, `app/staff/applicants/import-sheet.tsx:356-370`, `app/staff/re-applications/re-applications-table.tsx:44,58-68`, `app/staff/re-applications/[id]/comparison-table.tsx:33-62`, `app/staff/reopenings/requests-table.tsx:33-53`.
- styles: `applicants.css:17-18,21,45` (4 lines), `interviews.css:21-25` (5 lines), `re-applications.css:10,29-33` (6 lines), `reopenings.css:7`.
- nearest: `table` (`Table`, `rowHeader`, the b/small cell rule).
- verdict: variant. Name the cell in the kit (a `TableCell` with title, caption, tags, `closed`), documented with the table.
- size: S.
- risk: Interviews' fixed column widths.

**sheet-foot-summary**
- name: A live summary line in a sheet's foot
- what: "120 rows, 14 columns" in 13px quiet above Download CSV, `aria-live`.
- where: `app/staff/applicants/export-sheet.tsx:147-152`.
- styles: `applicants.css:35` (`ap-small`).
- nearest: `sheet` (foot holds buttons).
- verdict: variant. `Sheet` foot takes a `note` line.
- size: S.
- risk: none.

**list-state-in-address**
- name: A list's filters in the address
- what: Applicants keeps the filters as last chosen in state ahead of the URL, so a second change before the page arrives does not undo the first, and settles when results arrive (`setPendingFilters`). Interviews keeps search, filters, sort, page and the open row in the address with `history.replaceState`, so nothing goes to the server.
- where: `app/staff/applicants/applicants-list.tsx:103-122`, `app/staff/interviews/interviews-board.tsx:119-133`.
- styles: none.
- nearest: none.
- verdict: behaviour. A kit hook for list state in the address (server and client lists).
- size: M.
- risk: Back and Forward; `pending-filters.ts` is kept "for the top bar" and nothing reads it now (comment at `applicants-list.tsx:112-115`).

**rows-remembered**
- name: Rows per page remembered by a cookie
- what: Writes the `staff-list-rows` cookie when the Rows chip changes, reads it through `useSyncExternalStore` with a page-wide listener set, and keeps the first row in view (`pageKeeping`). DESIGN.md puts this behaviour on the Rows chip, but the code lives in the screen.
- where: `app/staff/interviews/interviews-board.tsx:84-90,123,139-143`; server read `app/staff/interviews/page.tsx:86`.
- styles: none.
- nearest: `list-foot` (`RowsChip`, `parseRows`).
- verdict: behaviour. Move into `RowsChip` or a `useRowsPerPage` hook.
- size: S.
- risk: the cookie is shared with other lists.

### Interviews (`app/staff/interviews/`)

Mostly kit already: `StickyTools`, `SearchField`, `Select` with `prefix`, `ChipPicker`, `DateChoice`, `FilterGroupsMenu`, `ColumnHeader`, `ChipPanel`, `ChoicesPanel`, `DatePanel`, `Highlight`, sticky `Table`, `ListFoot`, `RowsChip`, `PageHeader count`. Interviews findings filed above: filter-line, toolbar-row, toolbar-overrides, two-line-cell, key-figure, sheet-loading-skeleton, sheet-keeps-content, latest-request-wins, result-tag, list-state-in-address, rows-remembered, lead-chips. Also, `interview-sheet.tsx:11` imports `app/staff/applicants/[id]/lead.css`, and `page.tsx:5` imports `@/components/kit/rows` directly though `@/components/kit` exports `parseRows` and `DEFAULT_ROWS`.

**scroll-stage-top**
- name: Back to the top of the stage on a new page
- what: Choosing a page number scrolls `[data-stage-scroll]` to the top.
- where: `app/staff/interviews/interviews-board.tsx:417-420`.
- styles: none.
- nearest: `pagination`, `list-foot`.
- verdict: behaviour. `Pagination` with `onPage` (or `ListFoot`) scrolls the stage itself.
- size: S.
- risk: Applicants' Next page is a link and the server page scrolls on its own.

**empty-two-links**
- name: Empty state with two actions
- what: "Clear the search" and "Clear filters" as two TextLinks in one span passed as the EmptyState's single action.
- where: `app/staff/interviews/interviews-board.tsx:394-400`.
- styles: `interviews.css:15` (`iv-acts`).
- nearest: `empty-state` (README: "at most one action").
- verdict: variant. `EmptyState` allows a pair of text links (or the rule changes).
- size: S.
- risk: owner rule.

### Follow-ups (`app/staff/follow-ups/`)

**follow-up-row**
- name: Follow-up row: a row link with a phone link inside
- what: A `ListRow` in an `li`. The student's name is a link whose `::after` covers the whole row. The family's name and a `tel:` link sit at the end above that cover, so a tap on the number calls. The row turns Lavender Chrome on hover with 14px corners. The caption holds four lines (class and year, due date with a Tag, note, last contact). On a phone the family's name and number move under the text, 48px in.
- where: `app/staff/follow-ups/page.tsx:172-214`, list `page.tsx:158`.
- styles: `follow-ups.css:3-4,10-41` (about 30 lines, `fu-row`, `fu-open`, `fu-title`, `fu-number`, `fu-line`, `fu-due`, `fu-date`, `fu-note`, `fu-who`, `fu-guardian`, `fu-phone`).
- nearest: `list-row`, `link-rows` (`ListRow href` makes the whole row one link, which cannot hold a second link).
- verdict: variant. `ListRow` with a stretched main link and a `trailing` that may hold its own link, multi-line captions top-aligned, and the trailing under the text on a phone.
- size: M.
- risk: a stretched link and a nested interactive element need care for screen readers and keyboard order.

**listrow-overrides**
- name: Screen CSS that restyles ListRow
- what: `.fu-row .kit-row { align-items:flex-start }`, and under 600px `.fu-row .kit-row { flex-wrap:wrap }` and `.fu-row .kit-row-text { flex-basis: calc(100% - 48px) }`; `.fu-list > li + li` redraws the Mist line ListRow draws, because each row sits in an `li`; `.fu-row:hover` draws the hover the kit gives only to `a.kit-row`.
- where: `app/staff/follow-ups/follow-ups.css:4,12-14,37-40`.
- styles: 7 lines.
- nearest: `list-row`.
- verdict: kit-override. Moves into the follow-up-row variant.
- size: S.
- risk: as above.

### Re-applications (`app/staff/re-applications/`)

Filed above: text-link-href (`ra-number`, `ra-error-link`, `kit-link` back link), lead-chips (`LeadBadges`), list-count, two-line-cell, affected-records-list, actions-row.

**back-link**
- name: Link back to the list above the page title
- what: "Re-applications" as a `kit-link` above the PageHeader, 13.5px with 10px under it.
- where: `app/staff/re-applications/[id]/page.tsx:98-104`, used `page.tsx:58`.
- styles: `re-applications.css:6` (`ra-back`).
- nearest: `page-header` (`trail`: "Interviews › Amina Juma Mrisho").
- verdict: use-kit. `PageHeader trail`.
- size: S.
- risk: none.

**review-toggle**
- name: One button that swaps Reviewed and Unreviewed
- what: A small ghost ButtonLink in a `nav` reading "Show reviewed" or "Show unreviewed".
- where: `app/staff/re-applications/page.tsx:37-41`.
- styles: `re-applications.css:4`.
- nearest: `filter-pills` (`FilterPills` with `href`), `tabs`.
- verdict: use-kit. `FilterPills` with two links (Unreviewed, Reviewed) and `current`.
- size: S.
- risk: none.

**field-error-override**
- name: Screen CSS that shrinks FieldError
- what: `.ra-apply .kit-err p { font-size:12.5px; max-width:32ch }` makes the kit error smaller inside the comparison table's Apply cell.
- where: `app/staff/re-applications/re-applications.css:34`; used `app/staff/re-applications/[id]/apply-field.tsx:75`.
- styles: 1 line.
- nearest: `fields` (`FieldError`).
- verdict: kit-override. `FieldError` needs a `size="small"` for table cells.
- size: S.
- risk: none.

### Reopening requests (`app/staff/reopenings/`)

All kit (`PageHeader`, `Card`, `EmptyState inbox`, `Table` with the kit's b/small cells, `StatusChip`). Filed above: text-link-href (`rq-number`), lead-chips (`rq-chips`), two-line-cell (`rq-reason` width), page-skeleton. The table has no `onOpen`: only the Admission Number links to the record, as in Re-applications.

## Files read

Every `.tsx` and `.css` file in the area (96) was opened. For the files marked *, I read the JSX and CSS in full but only skimmed the code above the JSX (imports, state, server reads, outcome mapping), which is out of scope.

- `app/staff/applicants/[id]/adjust-payment.tsx` *
- `app/staff/applicants/[id]/closed-lead-banner.tsx`
- `app/staff/applicants/[id]/closure-details.tsx`
- `app/staff/applicants/[id]/decide-discount.tsx`
- `app/staff/applicants/[id]/decide-reopening.tsx`
- `app/staff/applicants/[id]/decline-details.tsx`
- `app/staff/applicants/[id]/decline-lead.tsx`
- `app/staff/applicants/[id]/discount-section.tsx`
- `app/staff/applicants/[id]/earlier-interviews.tsx`
- `app/staff/applicants/[id]/family-panel.tsx` *
- `app/staff/applicants/[id]/family-section.tsx`
- `app/staff/applicants/[id]/father-flow.tsx`
- `app/staff/applicants/[id]/father-school.tsx`
- `app/staff/applicants/[id]/fee-edit.tsx`
- `app/staff/applicants/[id]/follow-up-dialogs.tsx` * (every component and class in its JSX listed and checked; field-by-field props skimmed)
- `app/staff/applicants/[id]/follow-up-section.tsx`
- `app/staff/applicants/[id]/form-controls.tsx`
- `app/staff/applicants/[id]/gender-sheet.tsx` *
- `app/staff/applicants/[id]/group-invitation-section.tsx`
- `app/staff/applicants/[id]/group-invitation-send.tsx` *
- `app/staff/applicants/[id]/history/history.css`
- `app/staff/applicants/[id]/history/loading.tsx`
- `app/staff/applicants/[id]/history/page.tsx` *
- `app/staff/applicants/[id]/instalment-table.tsx`
- `app/staff/applicants/[id]/interview-fee.tsx` *
- `app/staff/applicants/[id]/interview-result.tsx` *
- `app/staff/applicants/[id]/interview-section.tsx` *
- `app/staff/applicants/[id]/lead-card.tsx`
- `app/staff/applicants/[id]/lead-editors.tsx`
- `app/staff/applicants/[id]/lead-header.tsx`
- `app/staff/applicants/[id]/lead-more-menu.tsx`
- `app/staff/applicants/[id]/lead-summary.tsx`
- `app/staff/applicants/[id]/lead-tabs.tsx`
- `app/staff/applicants/[id]/lead.css`
- `app/staff/applicants/[id]/loading.tsx`
- `app/staff/applicants/[id]/mark-agreement.tsx` *
- `app/staff/applicants/[id]/mark-lead.tsx` *
- `app/staff/applicants/[id]/next-step-card.tsx`
- `app/staff/applicants/[id]/overview-panels.tsx`
- `app/staff/applicants/[id]/page.tsx`
- `app/staff/applicants/[id]/panels.tsx`
- `app/staff/applicants/[id]/payment-list.tsx`
- `app/staff/applicants/[id]/pre-form-one-programme.tsx` *
- `app/staff/applicants/[id]/pre-form-one-tick-section.tsx`
- `app/staff/applicants/[id]/pre-form-one-tick.tsx` *
- `app/staff/applicants/[id]/prior-sibling.tsx` *
- `app/staff/applicants/[id]/re-application-section.tsx`
- `app/staff/applicants/[id]/record-payment.tsx` *
- `app/staff/applicants/[id]/record-visit.tsx` *
- `app/staff/applicants/[id]/referral-editor.tsx` *
- `app/staff/applicants/[id]/referral-section.tsx`
- `app/staff/applicants/[id]/register-interview.tsx` *
- `app/staff/applicants/[id]/reopen/lead-summary.tsx`
- `app/staff/applicants/[id]/reopen/loading.tsx`
- `app/staff/applicants/[id]/reopen/page.tsx` *
- `app/staff/applicants/[id]/reopen/request-form.tsx` *
- `app/staff/applicants/[id]/reopened-note.tsx`
- `app/staff/applicants/[id]/reopening-section.tsx`
- `app/staff/applicants/[id]/request-discount.tsx` *
- `app/staff/applicants/[id]/result-release-section.tsx` *
- `app/staff/applicants/[id]/result-release-send.tsx` *
- `app/staff/applicants/[id]/school-fee-section.tsx`
- `app/staff/applicants/[id]/seat-card.tsx`
- `app/staff/applicants/[id]/seat-priority-tag.tsx`
- `app/staff/applicants/[id]/sibling-group.tsx`
- `app/staff/applicants/[id]/withdraw-reopening.tsx` *
- `app/staff/applicants/applicant-sheet.tsx`
- `app/staff/applicants/applicants-list.tsx`
- `app/staff/applicants/applicants.css`
- `app/staff/applicants/export-sheet.tsx`
- `app/staff/applicants/import-sheet.tsx`
- `app/staff/applicants/loading.tsx`
- `app/staff/applicants/page.tsx`
- `app/staff/follow-ups/follow-ups.css`
- `app/staff/follow-ups/loading.tsx`
- `app/staff/follow-ups/page.tsx`
- `app/staff/interviews/interview-sheet.tsx`
- `app/staff/interviews/interviews-board.tsx`
- `app/staff/interviews/interviews.css`
- `app/staff/interviews/loading.tsx`
- `app/staff/interviews/page.tsx`
- `app/staff/interviews/result-tag.tsx`
- `app/staff/re-applications/[id]/apply-field.tsx` *
- `app/staff/re-applications/[id]/comparison-table.tsx` *
- `app/staff/re-applications/[id]/loading.tsx`
- `app/staff/re-applications/[id]/mark-reviewed.tsx` *
- `app/staff/re-applications/[id]/page.tsx` *
- `app/staff/re-applications/lead-badges.tsx`
- `app/staff/re-applications/loading.tsx`
- `app/staff/re-applications/page.tsx`
- `app/staff/re-applications/re-applications-table.tsx`
- `app/staff/re-applications/re-applications.css`
- `app/staff/reopenings/loading.tsx`
- `app/staff/reopenings/page.tsx` *
- `app/staff/reopenings/reopenings.css`
- `app/staff/reopenings/requests-table.tsx`

Not covered: the `.ts` files in these folders (`board.ts`, `rows.ts`, `search-params.ts`, `*-outcome.ts`, `*-actions.ts`, `format.ts`, `tabs.ts`, `lead-rows.ts`, `history/describe.ts` and others). They hold no markup or CSS; they are named above only where a display formatter or a behaviour lives in them.

Kit read for comparison: `components/kit/index.ts`, `README.md`, `details.tsx`, `chips.tsx`, `card.tsx`, `sheet.tsx`, `table.tsx` (props), `list-tools.tsx` (exports, `SearchField`, `StickyTools`, `RowsChip`, `ListFoot`), `button.tsx` (props), `avatar.tsx`, `page-header.tsx`, `list-row.tsx`, `timeline.tsx`, `message-box.tsx`, `code-chip.tsx`, `field.tsx` (props), `kit.css` (classes and the rules named above), `components/guided-form/index.ts`, `controls.tsx` (`ChoiceTiles` layouts), `icons.tsx`, `components/icons/index.ts`, `components/illustrations/index.ts`, `components/brand/index.ts`, `lib/design-site/catalog.ts`, and DESIGN.md (Layout, Components). Test selectors checked with grep in `e2e/` and `tests/`.

## Cross-area notes

- **TextLink as a link** (text-link-href): `.kit-link` on a raw `Link` and own link classes are likely in the agents, seats, fees and reports screens. One `TextLink href` fixes all of them.
- **Labelled field, error line, saved line, text classes**: these come from the record's `lead.css`, which seats, fees, check-in and the staff pages built before the kit probably copied. Search for `-field`, `-label`, `-hint`, `-error`, `-saved`, `-quiet` prefixes in other `app/staff/*` folders.
- **Confirm sheet, sheet busy, save-with-lost-fallback, fresh request id**: the "could not be confirmed. Check your connection…" sentence and the `if (pending) return` sheet guard will repeat in seats (`app/staff/seats/stream-sheets.tsx`, which the record imports), fees, agents and staff-and-roles.
- **Display formatters**: `tzs` is defined again in `app/apply/questions.tsx:51`, `app/staff/agents/discount-outcome.ts:11` and `app/staff/check-in/new/model.ts:439`; `formatShillings` lives in `app/staff/fees/format.ts`. Phones are formatted twice in this area alone.
- **Region and country finder**: `REGIONS` and `NO_SCHOOL_ASKED` come from `app/staff/check-in/new/model.ts`; check-in's previous-school question likely draws the same chip finder (region-chip-finder).
- **Lead chips and the two-line cell**: Home's check-in search, Seats and Reports list students with the same status-and-closure chips and name-over-number cells.
- **Filter line and list count**: any list that adopts the Interviews toolbar (Applicants revamp, prototype in memory) needs filter-line and `ListFoot`; build them before that revamp.
- **Cross-screen CSS**: `app/staff/interviews/interview-sheet.tsx:11` imports the record's `lead.css`, so `.kit-kv dt small` and the `lr-*` classes reach Interviews. Moving `lead.css` parts into the kit removes that link; until then a change to `lead.css` changes Interviews.
- **WhatsApp handoff and copy**: the agents' and promo-code screens share codes and messages; `useCopy` and the open-or-link helper belong next to `CodeChip` and `MessageBox`.
- **Page skeletons**: every staff `loading.tsx` probably builds header and card blocks by hand; a kit page skeleton would serve all of them.

```json
[
  {"id":"labelled-field","name":"Field with its label above, a hint under it, and its error","verdict":"new-part","nearest":"fields","size":"M","screens":["record","record sheets","export sheet"],"files":["app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/[id]/lead.css","app/staff/applicants/applicants.css","app/staff/applicants/export-sheet.tsx","app/staff/applicants/[id]/decide-discount.tsx","app/staff/applicants/[id]/decide-reopening.tsx","app/staff/applicants/[id]/decline-lead.tsx","app/staff/applicants/[id]/mark-lead.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/reopen/request-form.tsx","app/staff/applicants/[id]/follow-up-dialogs.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/adjust-payment.tsx","app/staff/applicants/[id]/prior-sibling.tsx","app/staff/applicants/[id]/request-discount.tsx","app/staff/applicants/[id]/referral-editor.tsx","app/staff/applicants/[id]/interview-result.tsx","app/staff/applicants/[id]/record-visit.tsx","app/staff/applicants/[id]/gender-sheet.tsx"]},
  {"id":"error-line","name":"Red error sentence under a field","verdict":"use-kit","nearest":"fields","size":"S","screens":["record","record sheets"],"files":["app/staff/applicants/[id]/lead.css","app/staff/applicants/[id]/decide-discount.tsx","app/staff/applicants/[id]/decide-reopening.tsx","app/staff/applicants/[id]/decline-lead.tsx","app/staff/applicants/[id]/father-school.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/mark-lead.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/withdraw-reopening.tsx","app/staff/applicants/[id]/reopening-section.tsx","app/staff/applicants/[id]/reopen/request-form.tsx","app/staff/applicants/[id]/referral-editor.tsx"]},
  {"id":"text-styles","name":"The screens' own text classes","verdict":"new-part","nearest":"none","size":"M","screens":["record","applicants list","interviews","re-applications","history"],"files":["app/staff/applicants/[id]/lead.css","app/staff/applicants/applicants.css","app/staff/interviews/interviews.css","app/staff/re-applications/re-applications.css","app/staff/applicants/[id]/history/history.css"]},
  {"id":"saved-line","name":"Green saved sentence after an inline save","verdict":"use-kit","nearest":"toast","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/[id]/lead.css","app/staff/applicants/[id]/follow-up-dialogs.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/adjust-payment.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/record-visit.tsx","app/staff/applicants/[id]/referral-editor.tsx","app/staff/applicants/[id]/interview-result.tsx","app/staff/applicants/[id]/interview-fee.tsx","app/staff/applicants/[id]/register-interview.tsx","app/staff/applicants/[id]/group-invitation-send.tsx","app/staff/applicants/[id]/result-release-send.tsx"]},
  {"id":"warn-line","name":"Orange warning sentence","verdict":"use-kit","nearest":"note","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/lead.css","app/staff/applicants/[id]/pre-form-one-programme.tsx","app/staff/applicants/[id]/pre-form-one-tick-section.tsx","app/staff/applicants/[id]/group-invitation-section.tsx","app/staff/applicants/[id]/result-release-send.tsx"]},
  {"id":"card-heading-action","name":"Card title with one action on the right","verdict":"variant","nearest":"cards-chips","size":"S","screens":["record","reopen"],"files":["app/staff/applicants/[id]/lead-card.tsx","app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/[id]/reopen/lead-summary.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"hand-made-card","name":"Record panels drawn as kit-card divs and sections","verdict":"use-kit","nearest":"cards-chips","size":"M","screens":["record","reopen","re-application"],"files":["app/staff/applicants/[id]/lead-card.tsx","app/staff/applicants/[id]/page.tsx","app/staff/applicants/[id]/next-step-card.tsx","app/staff/applicants/[id]/closed-lead-banner.tsx","app/staff/applicants/[id]/reopen/lead-summary.tsx","app/staff/applicants/[id]/discount-section.tsx","app/staff/applicants/[id]/family-section.tsx","app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/group-invitation-section.tsx","app/staff/applicants/[id]/interview-section.tsx","app/staff/applicants/[id]/pre-form-one-tick-section.tsx","app/staff/applicants/[id]/re-application-section.tsx","app/staff/applicants/[id]/reopening-section.tsx","app/staff/applicants/[id]/reopened-note.tsx","app/staff/applicants/[id]/referral-section.tsx","app/staff/applicants/[id]/school-fee-section.tsx","app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/re-applications/[id]/page.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"card-sub-heading","name":"Sub-heading inside a card","verdict":"use-kit","nearest":"sections-kv","size":"S","screens":["record","follow-ups"],"files":["app/staff/applicants/[id]/closure-details.tsx","app/staff/applicants/[id]/discount-section.tsx","app/staff/applicants/[id]/earlier-interviews.tsx","app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/reopening-section.tsx","app/staff/applicants/[id]/result-release-section.tsx","app/staff/applicants/[id]/school-fee-section.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/follow-ups/page.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"card-part","name":"A later part of a card below a Mist line","verdict":"use-kit","nearest":"sections-kv","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/result-release-section.tsx","app/staff/applicants/[id]/school-fee-section.tsx","app/staff/applicants/[id]/referral-section.tsx","app/staff/applicants/[id]/discount-section.tsx","app/staff/applicants/[id]/reopening-section.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"inset-box","name":"Outlined box inside a card and its waiting tint","verdict":"new-part","nearest":"cards-chips","size":"M","screens":["record"],"files":["app/staff/applicants/[id]/interview-section.tsx","app/staff/applicants/[id]/earlier-interviews.tsx","app/staff/applicants/[id]/pre-form-one-programme.tsx","app/staff/applicants/[id]/pre-form-one-tick-section.tsx","app/staff/applicants/[id]/register-interview.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"record-header","name":"The record's header","verdict":"variant","nearest":"page-header","size":"M","screens":["record","reopen"],"files":["app/staff/applicants/[id]/lead-header.tsx","app/staff/applicants/[id]/page.tsx","app/staff/applicants/[id]/reopen/lead-summary.tsx","app/staff/applicants/[id]/loading.tsx","app/staff/applicants/[id]/reopen/loading.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"initials-disc","name":"Solid indigo initials disc, 48px","verdict":"variant","nearest":"avatars","size":"S","screens":["record","reopen"],"files":["app/staff/applicants/[id]/lead-header.tsx","app/staff/applicants/[id]/lead.css","app/staff/applicants/[id]/loading.tsx","app/staff/applicants/[id]/reopen/loading.tsx"]},
  {"id":"next-step-banner","name":"Next-step card and closed-application banner","verdict":"variant","nearest":"cards-chips","size":"M","screens":["record"],"files":["app/staff/applicants/[id]/next-step-card.tsx","app/staff/applicants/[id]/closed-lead-banner.tsx","app/staff/applicants/[id]/mark-agreement.tsx","app/staff/applicants/[id]/record-visit.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"text-link-href","name":"A text link that goes somewhere, and a phone link","verdict":"variant","nearest":"button-states","size":"S","screens":["record","applicants list","re-applications","reopenings","follow-ups"],"files":["app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/group-invitation-section.tsx","app/staff/applicants/[id]/group-invitation-send.tsx","app/staff/applicants/[id]/result-release-send.tsx","app/staff/applicants/[id]/re-application-section.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/applicants-list.tsx","app/staff/re-applications/[id]/page.tsx","app/staff/re-applications/re-applications-table.tsx","app/staff/re-applications/[id]/apply-field.tsx","app/staff/reopenings/requests-table.tsx","app/staff/follow-ups/page.tsx","app/staff/applicants/[id]/lead.css","app/staff/re-applications/re-applications.css","app/staff/reopenings/reopenings.css","app/staff/follow-ups/follow-ups.css"]},
  {"id":"kv-hand-made","name":"Key-value lists written as raw dl.kit-kv","verdict":"variant","nearest":"sections-kv","size":"M","screens":["record","applicants sheet"],"files":["app/staff/applicants/[id]/school-fee-section.tsx","app/staff/applicants/[id]/pre-form-one-programme.tsx","app/staff/applicants/[id]/interview-section.tsx","app/staff/applicants/[id]/earlier-interviews.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/father-school.tsx","app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/applicant-sheet.tsx","app/staff/applicants/applicants.css","app/staff/applicants/[id]/lead.css"]},
  {"id":"kv-key-small-override","name":"Screen CSS that styles the kit key-value key","verdict":"kit-override","nearest":"sections-kv","size":"S","screens":["record","interviews sheet","applicants sheet"],"files":["app/staff/applicants/[id]/lead.css","app/staff/applicants/applicants.css"]},
  {"id":"inline-edit","name":"Inline editor on a card","verdict":"variant","nearest":"side-sheet","size":"L","screens":["record","applicants sheet","interviews sheet"],"files":["app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/father-school.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/interview-result.tsx","app/staff/applicants/[id]/prior-sibling.tsx","app/staff/applicants/[id]/request-discount.tsx","app/staff/applicants/[id]/referral-editor.tsx","app/staff/applicants/[id]/record-visit.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"confirm-sheet","name":"Decision sheet","verdict":"new-part","nearest":"sheet","size":"M","screens":["record"],"files":["app/staff/applicants/[id]/decide-discount.tsx","app/staff/applicants/[id]/decide-reopening.tsx","app/staff/applicants/[id]/mark-lead.tsx","app/staff/applicants/[id]/decline-lead.tsx","app/staff/applicants/[id]/withdraw-reopening.tsx","app/staff/applicants/[id]/referral-editor.tsx","app/staff/applicants/[id]/result-release-send.tsx","app/staff/applicants/[id]/sibling-group.tsx"]},
  {"id":"sheet-busy","name":"A sheet that will not close while it saves","verdict":"variant","nearest":"sheet","size":"S","screens":["record","applicants list"],"files":["app/staff/applicants/[id]/decide-discount.tsx","app/staff/applicants/[id]/decide-reopening.tsx","app/staff/applicants/[id]/decline-lead.tsx","app/staff/applicants/[id]/mark-lead.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/adjust-payment.tsx","app/staff/applicants/[id]/follow-up-dialogs.tsx","app/staff/applicants/[id]/father-flow.tsx","app/staff/applicants/export-sheet.tsx","app/staff/applicants/import-sheet.tsx"]},
  {"id":"import-steps","name":"Steps line in a sheet head","verdict":"new-part","nearest":"step-track","size":"S","screens":["applicants import sheet"],"files":["app/staff/applicants/import-sheet.tsx","app/staff/applicants/applicants.css"]},
  {"id":"compare-pair","name":"Two names side by side","verdict":"new-part","nearest":"none","size":"S","screens":["record","applicants sheet"],"files":["app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/father-flow.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"sibling-member-list","name":"Sibling group member rows","verdict":"variant","nearest":"list-row","size":"M","screens":["record","applicants sheet"],"files":["app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/applicant-sheet.tsx","app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"change-preview","name":"Before you save / If you grant it preview","verdict":"new-part","nearest":"sections-kv","size":"M","screens":["record","applicants sheet"],"files":["app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"message-preview","name":"Fixed message shown before sending","verdict":"variant","nearest":"message-box","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/group-invitation-section.tsx","app/staff/applicants/[id]/result-release-section.tsx","app/staff/applicants/[id]/result-release-send.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"copy-action","name":"Copy to clipboard with a Copied line","verdict":"behaviour","nearest":"code-chip","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/result-release-send.tsx","app/staff/applicants/[id]/group-invitation-send.tsx"]},
  {"id":"whatsapp-handoff","name":"Open WhatsApp in a new tab with the blocked-tab fallback","verdict":"behaviour","nearest":"none","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/result-release-send.tsx","app/staff/applicants/[id]/group-invitation-send.tsx"]},
  {"id":"request-block","name":"A waiting request","verdict":"new-part","nearest":"list-row","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/discount-section.tsx","app/staff/applicants/[id]/reopening-section.tsx"]},
  {"id":"dated-entry-lists","name":"Hand-made lists of dated entries","verdict":"use-kit","nearest":"timeline","size":"M","screens":["record"],"files":["app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/[id]/discount-section.tsx","app/staff/applicants/[id]/reopening-section.tsx","app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/re-application-section.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"payment-row","name":"Payment row","verdict":"new-part","nearest":"list-row","size":"M","screens":["record"],"files":["app/staff/applicants/[id]/payment-list.tsx","app/staff/applicants/[id]/school-fee-section.tsx"]},
  {"id":"change-trail","name":"Trail of changes under an entry","verdict":"variant","nearest":"timeline","size":"S","screens":["record","history"],"files":["app/staff/applicants/[id]/payment-list.tsx","app/staff/applicants/[id]/history/page.tsx","app/staff/applicants/[id]/lead.css","app/staff/applicants/[id]/history/history.css"]},
  {"id":"key-figure","name":"A big figure with its label and tag","verdict":"new-part","nearest":"stat-card","size":"S","screens":["record","interviews sheet"],"files":["app/staff/applicants/[id]/interview-section.tsx","app/staff/interviews/interview-sheet.tsx","app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/referral-section.tsx","app/staff/interviews/interviews.css"]},
  {"id":"code-field","name":"Referral code typed into a plain field","verdict":"use-kit","nearest":"names-codes","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/referral-editor.tsx"]},
  {"id":"debounced-lookup","name":"Look up as the person types","verdict":"behaviour","nearest":"type-ahead","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/referral-editor.tsx"]},
  {"id":"note-title","name":"Note with a bold first sentence","verdict":"variant","nearest":"note","size":"S","screens":["record","applicants import sheet"],"files":["app/staff/applicants/[id]/seat-card.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/gender-sheet.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/father-flow.tsx","app/staff/applicants/import-sheet.tsx","app/staff/applicants/applicants.css"]},
  {"id":"note-action","name":"Note with an action inside","verdict":"variant","nearest":"note","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/follow-up-dialogs.tsx"]},
  {"id":"affected-records-list","name":"The children a change also reaches","verdict":"new-part","nearest":"note","size":"S","screens":["record","re-application"],"files":["app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/lead-editors.tsx","app/staff/re-applications/[id]/page.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"checkbox-value-line","name":"A chosen value under a tick box","verdict":"variant","nearest":"form-parts","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/prior-sibling.tsx","app/staff/applicants/[id]/lead.css"]},
  {"id":"region-chip-finder","name":"Region finder: a field then six region chips","verdict":"use-kit","nearest":"type-ahead","size":"S","screens":["record","applicants sheet"],"files":["app/staff/applicants/[id]/father-school.tsx"]},
  {"id":"guided-icon-on-staff","name":"The guided form's one-colour icon on a staff screen","verdict":"old-part","nearest":"icons","size":"S","screens":["record","applicants sheet"],"files":["app/staff/applicants/[id]/father-school.tsx"]},
  {"id":"field-width-tailwind","name":"Kit fields narrowed with Tailwind","verdict":"kit-override","nearest":"fields","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/adjust-payment.tsx","app/staff/applicants/[id]/interview-result.tsx","app/staff/applicants/[id]/referral-editor.tsx"]},
  {"id":"pick-to-advance","name":"Pick an answer and move on","verdict":"behaviour","nearest":"guided-form","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/father-flow.tsx","app/staff/applicants/[id]/gender-sheet.tsx"]},
  {"id":"sheet-steps","name":"Steps inside one sheet, with Back","verdict":"behaviour","nearest":"sheet","size":"M","screens":["record","applicants import sheet"],"files":["app/staff/applicants/[id]/decline-lead.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/import-sheet.tsx"]},
  {"id":"fresh-form-per-open","name":"A fresh form and request id each time a sheet opens","verdict":"behaviour","nearest":"sheet","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/follow-up-dialogs.tsx","app/staff/applicants/[id]/adjust-payment.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/fee-edit.tsx"]},
  {"id":"save-with-lost-fallback","name":"Save with a could-not-be-confirmed fallback","verdict":"behaviour","nearest":"none","size":"M","screens":["record","applicants list"],"files":["app/staff/applicants/[id]/lead-editors.tsx","app/staff/applicants/[id]/decide-discount.tsx","app/staff/applicants/[id]/decide-reopening.tsx","app/staff/applicants/[id]/decline-lead.tsx","app/staff/applicants/[id]/father-school.tsx","app/staff/applicants/[id]/father-flow.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/adjust-payment.tsx","app/staff/applicants/[id]/interview-result.tsx","app/staff/applicants/[id]/group-invitation-send.tsx","app/staff/applicants/import-sheet.tsx","app/staff/applicants/applicants-list.tsx"]},
  {"id":"open-with-today","name":"Opening… before a form opens","verdict":"behaviour","nearest":"none","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/record-payment.tsx","app/staff/applicants/[id]/interview-result.tsx","app/staff/applicants/[id]/record-visit.tsx","app/staff/applicants/[id]/follow-up-dialogs.tsx","app/staff/applicants/[id]/adjust-payment.tsx"]},
  {"id":"focus-handling","name":"Focus moves the screens do by hand","verdict":"behaviour","nearest":"side-sheet","size":"S","screens":["record","applicants import sheet"],"files":["app/staff/applicants/[id]/record-visit.tsx","app/staff/applicants/import-sheet.tsx","app/staff/applicants/[id]/sibling-group.tsx"]},
  {"id":"latest-request-wins","name":"Only the latest answer counts","verdict":"behaviour","nearest":"none","size":"S","screens":["applicants list","interviews","record"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/interviews/interview-sheet.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/applicants/[id]/sibling-group.tsx","app/staff/applicants/[id]/gender-sheet.tsx"]},
  {"id":"sheet-keeps-content","name":"A side sheet keeps its row while it slides out","verdict":"behaviour","nearest":"side-sheet","size":"S","screens":["interviews","applicants list"],"files":["app/staff/interviews/interview-sheet.tsx","app/staff/applicants/applicants-list.tsx"]},
  {"id":"sheet-loading-skeleton","name":"Hand-made loading inside the Interviews sheet","verdict":"use-kit","nearest":"loading-state","size":"S","screens":["interviews"],"files":["app/staff/interviews/interview-sheet.tsx","app/staff/interviews/interviews.css"]},
  {"id":"file-download","name":"Download a file from the page","verdict":"behaviour","nearest":"none","size":"S","screens":["applicants list"],"files":["app/staff/applicants/import-sheet.tsx","app/staff/applicants/export-sheet.tsx"]},
  {"id":"display-formatters","name":"Date, money and phone formatting for display","verdict":"behaviour","nearest":"none","size":"M","screens":["applicants list","record","history","follow-ups","re-applications"],"files":["app/staff/applicants/page.tsx","app/staff/applicants/import-sheet.tsx","app/staff/applicants/[id]/payment-list.tsx","app/staff/applicants/[id]/history/page.tsx","app/staff/applicants/[id]/fee-edit.tsx","app/staff/re-applications/format.ts","app/staff/fees/format.ts"]},
  {"id":"lead-chips","name":"Status chip with closure chip and line tags","verdict":"variant","nearest":"chips","size":"S","screens":["applicants list","applicants sheet","record","re-applications","reopenings","interviews sheet"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/applicants/applicant-sheet.tsx","app/staff/applicants/[id]/lead-header.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/re-applications/lead-badges.tsx","app/staff/reopenings/requests-table.tsx","app/staff/interviews/interview-sheet.tsx","app/staff/applicants/applicants.css","app/staff/re-applications/re-applications.css","app/staff/reopenings/reopenings.css","app/staff/interviews/interviews.css"]},
  {"id":"result-tag","name":"Interview result chip","verdict":"variant","nearest":"chips","size":"S","screens":["interviews","interviews sheet","record"],"files":["app/staff/interviews/result-tag.tsx","app/staff/interviews/interviews-board.tsx","app/staff/interviews/interview-sheet.tsx","app/staff/applicants/[id]/interview-section.tsx"]},
  {"id":"quiet-empty-line","name":"Nothing yet as a quiet line","verdict":"variant","nearest":"empty-state","size":"S","screens":["record","history","applicants sheet"],"files":["app/staff/applicants/[id]/history/page.tsx","app/staff/applicants/[id]/overview-panels.tsx","app/staff/applicants/[id]/school-fee-section.tsx","app/staff/applicants/[id]/follow-up-section.tsx","app/staff/applicants/[id]/referral-section.tsx","app/staff/applicants/[id]/group-invitation-section.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/discount-section.tsx","app/staff/applicants/[id]/interview-section.tsx","app/staff/applicants/applicant-sheet.tsx"]},
  {"id":"more-actions-menu","name":"More menu with stacked action buttons","verdict":"variant","nearest":"popover","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/lead-more-menu.tsx"]},
  {"id":"tick-saves-at-once","name":"Tick boxes that save the moment they change","verdict":"use-kit","nearest":"form-parts","size":"S","screens":["record"],"files":["app/staff/applicants/[id]/pre-form-one-tick.tsx","app/staff/applicants/[id]/prior-sibling.tsx"]},
  {"id":"actions-row","name":"Row of small buttons","verdict":"layout-part","nearest":"buttons","size":"S","screens":["record","interviews","re-application"],"files":["app/staff/applicants/[id]/lead.css","app/staff/interviews/interviews.css","app/staff/re-applications/re-applications.css","app/staff/applicants/[id]/decide-discount.tsx","app/staff/applicants/[id]/family-panel.tsx","app/staff/applicants/[id]/record-payment.tsx","app/staff/interviews/interviews-board.tsx","app/staff/re-applications/[id]/mark-reviewed.tsx"]},
  {"id":"page-stack","name":"Column stacks with gaps","verdict":"layout-part","nearest":"bento","size":"S","screens":["record","applicants list","interviews","re-applications","follow-ups"],"files":["app/staff/applicants/[id]/lead.css","app/staff/applicants/applicants.css","app/staff/interviews/interviews.css","app/staff/re-applications/re-applications.css","app/staff/follow-ups/follow-ups.css"]},
  {"id":"page-skeleton","name":"Loading pages drawn by hand","verdict":"layout-part","nearest":"skeleton","size":"S","screens":["applicants list","interviews","follow-ups","re-applications","reopenings","record","history","reopen"],"files":["app/staff/applicants/loading.tsx","app/staff/interviews/loading.tsx","app/staff/follow-ups/loading.tsx","app/staff/re-applications/loading.tsx","app/staff/re-applications/[id]/loading.tsx","app/staff/reopenings/loading.tsx","app/staff/applicants/[id]/loading.tsx","app/staff/applicants/[id]/history/loading.tsx","app/staff/applicants/[id]/reopen/loading.tsx"]},
  {"id":"filter-line","name":"What the list is filtered by, with Clear","verdict":"new-part","nearest":"filter-groups","size":"S","screens":["applicants list","interviews"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/interviews/interviews-board.tsx","app/staff/applicants/applicants.css","app/staff/interviews/interviews.css"]},
  {"id":"tag-wrap-override","name":"A Tag made to wrap","verdict":"kit-override","nearest":"chips","size":"S","screens":["applicants list"],"files":["app/staff/applicants/applicants.css","app/staff/applicants/applicants-list.tsx"]},
  {"id":"list-count","name":"The count over a list and the page numbers under it, apart","verdict":"use-kit","nearest":"list-foot","size":"S","screens":["applicants list","re-applications","follow-ups"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/re-applications/page.tsx","app/staff/applicants/applicants.css","app/staff/re-applications/re-applications.css","app/staff/follow-ups/follow-ups.css"]},
  {"id":"toolbar-row","name":"The row of list tools","verdict":"layout-part","nearest":"list-toolbar","size":"S","screens":["applicants list","interviews","re-applications"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/interviews/interviews-board.tsx","app/staff/re-applications/page.tsx","app/staff/applicants/applicants.css","app/staff/interviews/interviews.css","app/staff/re-applications/re-applications.css"]},
  {"id":"toolbar-overrides","name":"Screen CSS that resizes kit tools","verdict":"kit-override","nearest":"list-toolbar","size":"S","screens":["applicants list","interviews"],"files":["app/staff/applicants/applicants.css","app/staff/interviews/interviews.css","app/staff/applicants/applicants-list.tsx","app/staff/interviews/interviews-board.tsx"]},
  {"id":"two-line-cell","name":"A table cell with a name over a caption and tags","verdict":"variant","nearest":"table","size":"S","screens":["applicants list","interviews","applicants import sheet","re-applications","reopenings"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/interviews/interviews-board.tsx","app/staff/applicants/import-sheet.tsx","app/staff/re-applications/re-applications-table.tsx","app/staff/re-applications/[id]/comparison-table.tsx","app/staff/reopenings/requests-table.tsx","app/staff/applicants/applicants.css","app/staff/interviews/interviews.css","app/staff/re-applications/re-applications.css","app/staff/reopenings/reopenings.css"]},
  {"id":"sheet-foot-summary","name":"A live summary line in a sheet's foot","verdict":"variant","nearest":"sheet","size":"S","screens":["applicants export sheet"],"files":["app/staff/applicants/export-sheet.tsx","app/staff/applicants/applicants.css"]},
  {"id":"list-state-in-address","name":"A list's filters in the address","verdict":"behaviour","nearest":"none","size":"M","screens":["applicants list","interviews"],"files":["app/staff/applicants/applicants-list.tsx","app/staff/interviews/interviews-board.tsx"]},
  {"id":"rows-remembered","name":"Rows per page remembered by a cookie","verdict":"behaviour","nearest":"list-foot","size":"S","screens":["interviews"],"files":["app/staff/interviews/interviews-board.tsx","app/staff/interviews/page.tsx"]},
  {"id":"scroll-stage-top","name":"Back to the top of the stage on a new page","verdict":"behaviour","nearest":"pagination","size":"S","screens":["interviews"],"files":["app/staff/interviews/interviews-board.tsx"]},
  {"id":"empty-two-links","name":"Empty state with two actions","verdict":"variant","nearest":"empty-state","size":"S","screens":["interviews"],"files":["app/staff/interviews/interviews-board.tsx","app/staff/interviews/interviews.css"]},
  {"id":"follow-up-row","name":"Follow-up row: a row link with a phone link inside","verdict":"variant","nearest":"list-row","size":"M","screens":["follow-ups"],"files":["app/staff/follow-ups/page.tsx","app/staff/follow-ups/follow-ups.css"]},
  {"id":"listrow-overrides","name":"Screen CSS that restyles ListRow","verdict":"kit-override","nearest":"list-row","size":"S","screens":["follow-ups"],"files":["app/staff/follow-ups/follow-ups.css"]},
  {"id":"back-link","name":"Link back to the list above the page title","verdict":"use-kit","nearest":"page-header","size":"S","screens":["re-application"],"files":["app/staff/re-applications/[id]/page.tsx","app/staff/re-applications/re-applications.css"]},
  {"id":"review-toggle","name":"One button that swaps Reviewed and Unreviewed","verdict":"use-kit","nearest":"filter-pills","size":"S","screens":["re-applications"],"files":["app/staff/re-applications/page.tsx","app/staff/re-applications/re-applications.css"]},
  {"id":"field-error-override","name":"Screen CSS that shrinks FieldError","verdict":"kit-override","nearest":"fields","size":"S","screens":["re-application"],"files":["app/staff/re-applications/re-applications.css","app/staff/re-applications/[id]/apply-field.tsx"]}
]
```
