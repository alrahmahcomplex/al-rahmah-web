### Sheets and dialogs
- A sheet opens a row's record, a review or a confirmation, over a frosted Indigo Night backdrop (40%, 6px blur).
- The public forms use the same kit `Sheet`: the Admission form's class and offer sheets, and the `StartOverSheet` on the Admission form and the Discount code pages.
- Small edits inside an open sheet (a fee, a name, a previous school) open inline in that sheet's body, not as a second sheet (`InlineEditor`).
- **Form in place** (`InPlaceForm`, the applicant record's Edit fee, Record visit, Record payment and the rest): a form that opens on a record's card sits under a dashed line, 14px below it, its parts 14px apart, at most 36rem wide (full width inside a sheet). Save and Cancel sit 8px apart on the left.
- **Confirm in place** (`InlineEditor`, Promo codes' Pause, Resume and End): under a dashed line, centred, the words, the reason, then the Small confirm first and Cancel 10px after it. The confirm is outlined Red for a step for good (End), outlined dark orange for one that can be undone (Pause), Go otherwise. While it saves it says Saving… and its Cancel is dimmed. Under a row of buttons that has its own dashed line (`InPlaceForm as="section"`, Promo codes), it opens 14px below them. Fields that open the same way with no buttons of their own, saved by the sheet's foot, are `InlineFields` (Seats' stream sheet).
- A setting shown read-only with Edit on top (Fee schedule) swaps to its form in place, and says what was saved beside Edit afterwards (`ReadWithEdit`).
- Escape and the backdrop close it, except while it saves: then it stays open and its fields are locked until the save ends (`busy`, `LockedFields`). `LockedFields dim` fades a form switched off as a whole once to 0.7 (Staff and roles' Invite someone).
- A decision sheet stays open until its save ends. Meanwhile its Cancel is dimmed and does nothing; the keyboard can still reach it and a screen reader says it is unavailable (`aria-disabled`, not `disabled`).
- A decision is `ConfirmSheet`: the question as the title ("Refuse ASHA the discount?"), what follows as the hint, any reason or choice in the body, then the decision's button and Cancel (or "Keep it"). The button is Go, Bad (`tone="bad"`) to refuse, take away or clear, or Warn (`tone="warn"`) to withdraw, and says what it is doing while it saves ("Refusing…"). It sends the form in its body (`form`) or runs `onConfirm`. Used by the discount and reopening decisions, Mark inactive and Archive, Withdraw, Clear the referral code, Approve an agent, Switch off or on an agent, Remove this sign-in, Send invites, the roles' questions and Reset demo. A decision whose button waits on loaded data or a typed reason takes `ready={false}` until then: the button stays off, in the same look.
- A sheet that goes through steps shows them in its chips row (`SheetSteps`). A count of what the foot's button acts on sits above it (`SheetFootCount`). Deleting what the sheet edits is its last part, under a line (`SheetDeleteSection`). Who a record is assigned to is its name with Assign or Change, and the staff to pick from in an outlined box under it (`AssigneePicker`, Applicants' side sheet).
- Focus moves to the title on open and returns to the opener on close. Tab stays inside.
- Opening takes 320ms.

**Placements** (one component, three placements)
- **Bottom** (always on a phone): rises from the bottom, up to 520px wide and 92% of the screen tall, 28px top corners, the Sheet shadow.
- **Centre** (from 720px): a 28px-cornered card in the middle. It settles from 96% scale.
- **Side** (from 720px): 440px wide, 12px from the right, top and bottom of the window, 28px corners. It slides in from the right.

**Parts** (every sheet has three)
- **Head:** stays at the top, over a 1px Lavender Mist line: the title in the Question style (left-aligned), an optional hint and chips, and a 36px round Close button in the top-right corner.
- **Body:** the only part that scrolls, with a thin Lavender Mist scrollbar and `overscroll-behavior: contain`. A question whose words fit in the title and hint (Sign out?) leaves it empty.
- **Foot:** stays at the bottom, over a 1px Lavender Mist line: the Go button, then the Ghost button, both wide.
