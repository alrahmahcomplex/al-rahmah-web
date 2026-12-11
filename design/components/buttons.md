### Buttons
- **Go:** Sunrise Orange pill, 44px, 22px side padding, white Exo 600 italic 16px, Sun lift. Hover: Sunrise Ember and a 2px rise. Press: scale 0.96. Pending: 70% opacity, no rise, and the label says what is happening ("Saving…"). A Continue button always ends with the `right` chevron.
- **Ghost:** white pill, thin Line Strong outline, indigo label. Hover: Lavender Whisper. The other way forward ("Review", "Yes, add a student").
- **Bad:** white pill, thin Alert Red outline, red label. Hover: Red Tint. A step that removes, declines or clears ("Decline application", "Yes, clear the form").
- **Warn:** white pill, thin Sunrise Deep (`#b35500`) outline and label. Hover: Orange Tint. A step back that can be undone ("Withdraw request").
- **Only Go is filled.** No button is ever filled red or indigo. A sheet that asks whether to sign out confirms with a Bad button. A notice whose only step is to sign out uses the Go button.
- **Small:** 36px tall, 16px padding, 14px label. For actions inside a card or a page header.
- **Wide:** full width, at least 52px, 18px label. At the foot of a task card or sheet. A wide ghost is 64px with 24px corners.
- **Slim** (`size="slim"`, owner 30 Nov 2026): full width, at least 52px, 16px label, a full pill in every variant. For plain actions stacked in a card, such as Share and Copy in the Discount code app, the second step under a sign-in form, and the pair at the end of Register. A screen never squeezes a wide button to get this size.
- **Wrap** (`wrap`): a long label takes a second line, centred, and the button grows with it: 8px × 16px inside a slim button, 6px top and bottom inside a small one (the activity log's step on a phone). A screen never sets a button's height, padding or label size itself.
- **Round:** a 44px outlined circle in a guided form (Back, Start over, the brand menu). A 40px outlined circle in the staff top bar (the bell, the Menu button). A 36px borderless circle to close a sheet. Hover: Lavender Whisper. Press: scale 0.92. As a link to a page (`RoundButtonLink`). The quiet one (`RoundButton quiet`, the sidebar toggle) has no outline or fill at rest: Lavender Chrome on hover, Lavender Whisper while pressed. The 40px Back left of a page title is `BackButton` (below).
- **Words or a round icon** (`WideOrRoundButton`, Details on a Marketing Agent's record page): a page action that keeps its words on a computer as a ghost button with its icon, and shows only its 40px round icon button under 720px, named by the same words.
- **Call the office** (`CallOffice`, the Admission form, the agents' Home, the public pages): centred, a 14px Slate line, then the office's number as a call link 4px under it: Exo 700 italic 18px Rahmah Indigo with the 20px phone icon, a 44px tall pill that turns pale blue on hover. With `small` (the public sign-in pages) it is a 13px Slate line and a 14px underlined Indigo link with a 16px phone icon, as the link request drew it.
- **Text link:** indigo, 600, 14px, underlined 3px below ("Edit", "Add", "Clear"). On a line of its own, such as Not known yet under a question, it is a 44px tall tap target with 14px at each side (`tap`). A link to a page inside a line or a table cell (`TextLinkTo inText`: Open Family, an Admission Number, a mobile number as a `tel:` link on Marketing Agents) takes that line's size and line height; on a line of its own at a card's foot (Reports' Show all time for 2026, Open the Seats screen) it keeps the 14px, in a `ButtonRow links` so it is as wide as its words; a link to another site opens in a new tab (`external`). Inside an error line it keeps the line's colour and weight (`ink`: a re-application's "already on file" Admission Number). A card title that opens its page (`TextLinkTo heading`, a class's name on Seats) keeps the title's own font and colour and is underlined, 4px below, only under the mouse. A text link that can't act yet (`disabled`, Send again during its countdown) is Slate Quiet with no underline. The quiet link (`QuietLink`: Forgot your password? on the sign-in card, Staff sign-in under the landing page and the 404, Home under the 500): 400 14px Slate Quiet, no underline, a 44px tall target with 12px at each side; indigo and underlined on hover.
- **Page actions:** a page header's buttons are Small, each with its icon first: Import (`upload`), Export (`download`), Register students (`plus`, Go).
- **Rows of buttons** (`ButtonRow`): buttons side by side 8px apart, wrapping, left-aligned. A row with text links in it is 14px across, 6px between wrapped lines (`links`), so a link never sits 8px from a button or another link. Two buttons that share the row half and half sit 10px apart, as tall as the taller, and one alone takes the whole row (`halves`: Register students' finish, the class-move question). Buttons one under another sit 8px apart (`stack`); Slim and Wide ones keep their full width (the agents' Share and Copy). Two Wide buttons one under another, each across the row, sit 12px apart (`wide`: Clear the form's Yes and No, the first-visit language card's Kiswahili and English). A line with its action at the end (`ActionLine`, Seats' year line with Bring up streams) keeps the action 16px to its right, wrapping under the line 10px down when there is no room. A button with a short line beside it (`ButtonLine`) keeps the line 12px away, wrapping under it: Fee schedule's Edit with its saved line (`ReadWithEdit`), Staff and roles' Send invite with what happens next. A row is centred only under a centred part (`centre`); a form in place keeps its row on the left (`InPlaceForm`). A card head's own buttons are `CardHead`'s `actions`, 6px apart (Cards).

**Folding button** (`FoldingButton`, Home #323 and Applicants)
- A page's main Go link, at a kit size: Wide on Home (52px, 18px), Small on Applicants.
- When its place scrolls up out of view, it folds into a 48px round Sunrise Orange button with its white icon, in the stage's top right gutter. On a phone it is 56px, bottom right.
- It unfolds into place when its place returns. Fold 420ms, unfold 380ms, easing out. Under reduced motion it swaps without moving.
- While it is folded, a stuck list toolbar ends 8px before it only where they would meet (#666): 70px less the room between the toolbar and the stage's edge. On a wide screen, or with the sidebar folded, the toolbar keeps its full width. Measured again when the window or the sidebar changes size. On a phone nothing moves.

**Back** (`BackButton`, #514)
- The 40px Round Back with the `back` arrow, left of a page title (`PageHeader back`) or a record's name.
- It goes to the page you came from in the app, like the browser's back arrow, so filters and scroll are as they were left.
- A page reached with the browser's back arrow still goes to the page before it, so Back never bounces between two pages.
- Back passes the page's own tabs (`?tab=`, the kit's Tabs) and lands on the page before them. A page with other steps in its query names them in `pageParams`, such as a record's `["tab", "from"]`. Any other query change, such as a list's year, is another page, and Back stops there.
- Opened directly (a link from WhatsApp, a bookmark, a new tab), it goes to the page's fallback: Applicants from a record, Home from the Family page.
- It is a link to the fallback, so it works before the page's script runs, and a middle click opens the fallback in a new tab.
- It is the only Back on a page. No "Back to Home" or "Back to the application" buttons under a page.
- The agents' top bar uses it for its Back too.

**Go back, or Home** (`GoBackOrHome`, #509)
- The Go button of a page that does not exist.
- Reached from one of our pages in the same tab, it says **Go back** and returns there, like the browser's back arrow, so filters and scroll are as they were left.
- Opened directly (typed, pasted, a bookmark, a link from WhatsApp or another site, an old link opened in a new tab), it says **Go to Home** and opens Home.
- Public pages say **Rudi nyuma · Go back** or **Rudi mwanzo · Home**, in a wide Go button.
- A staff page counts only a staff page before it, so a staff page reached from the public site counts as opened directly.
- `useCameFromApp()` gives the same answer to any part that needs the page before. `PageTrail`, in the root layout, keeps the tab's note.

**Focus**
- Buttons, choices, links and rows show a 3px indigo outline at 47% (`--gf-focus-ring`), 2px out: 3.16:1 on Paper and 3.07:1 on Lavender Whisper, over the 3:1 a focus ring needs. A control drawn outside the kit takes the same ring with the `kit-focus` class (the Kiswahili | English switch).
- The guided form draws the same ring everywhere, the public forms included (#403). Its choices, round buttons and switch draw it in `guided-form.css`. `ContinuePill`, `ChangeLink`, `OfferPill`, `InfoButton` and the brand menu draw it through `ring-(color:--gf-focus-ring)` (they were 40%, 2.59:1 on Paper).
- Every kit button and link draws the same `--gf-focus-ring` ring (#451).
- Fields are different: their outline turns solid indigo, with a 4px ring at 12% (see Inputs).
- A sub-page that always goes back to one page (Register students, Check-in) has the Back pill above it (`BackPill`): a small outlined pill on white, "‹ Home".
