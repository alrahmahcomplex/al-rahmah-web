### Public pages
- One column, phone first. Content sits in a centred stack.
- Hero cards are narrow (325px, capped at 90vw), on the lavender wash.
- Page padding: 16px on phones, 32px from 640px.
- The Admission form opens with the brand top bar and runs inside one task card.
- The sign-in pages, the landing page, 404 and 500 sit in the `BrandCard`: 400px, 32px at each side, the logo and the AL-RAHMAH COMPLEX band. The 404 and 500 leave out the logo and band (`plain`). The sign-in pages keep their contents to 288px; the landing page, 404 and 500 use the card's whole width (`wide`).
- A step's or result's title is the `TaskTitle`, 26px, and big on the landing page, 404 and 500. The sign-in pages' Go button is wide with the chevron. The Discount code's result is the `FinishedState`, with the `CodeDisplay`, the `LinkBox`, Slim ghost Copy and Share, and a wide Go button with the chevron. The Admission form moves to these in #508 step 8.
- A guided form asks before clearing in the `StartOverSheet`. Its words are `START_OVER_WORDS` (lib/start-over-words.ts), one copy for every form.
- A quiet link on its own line under a card (Forgot your password?, Staff sign-in) is the `QuietLink`.
