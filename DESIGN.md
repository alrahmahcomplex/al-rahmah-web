# Design System: Al-Rahmah Complex

One design language for parents and staff: an open invitation, from the Admission form to the admissions desk.

## How to use this file

- This file is an index. Each rule is a short file under `design/`. Open only the file that you need.
- A file's path is also its page. `design/components/buttons.md` is `rules/components/buttons` in the `kit` tool and `/rules/components/buttons` on the design site (design.alrahmahcomplex.or.tz).
- To find a word, search the `design/` folder, or use `find` in the `kit` tool.
- For one kit part (its import, its example, its code), open `parts/<id>` in the `kit` tool. `lib/design-site/catalog.ts` lists the parts.
- To add a section, add its file and its line in the list below. A file starts with its heading: `##` for a section, `###` for a sub-section. The file's name is the heading in lower case with hyphens.

## Rules for every screen

1. Use only kit parts. Import each part. Do not draw a part, an icon or the logo again. ([design/components.md](design/components.md))
2. If the kit does not have a part, or a part does not fit, ask the owner before you make or change one. With a yes, add or change the part in the kit first. Then use it. ([design/components.md](design/components.md))
3. Put each page in the shell. (`parts/shell` in the `kit` tool)
4. Use one orange button on a screen, for the next step. Put white text and white icons on orange. ([design/colors/named-rules.md](design/colors/named-rules.md))
5. Use a token for each colour, shadow and time. Do not write a colour value in a screen. (`app/tokens.css`)
6. Use Exo italic for titles, questions and buttons. Use Geist for all other text. ([design/typography/named-rules.md](design/typography/named-rules.md))
7. Lift only the card that holds the task. ([design/elevation-depth/named-rules.md](design/elevation-depth/named-rules.md))
8. Do not change the look of a kit part in the CSS of a screen. ([design/dos-and-donts/dont.md](design/dos-and-donts/dont.md))
9. Add a reduced-motion rule with each animation. ([design/states/motion.md](design/states/motion.md))

## Named rules

- The One Invitation Rule: [design/colors/named-rules.md](design/colors/named-rules.md)
- The ShuleFasta Button Rule: [design/colors/named-rules.md](design/colors/named-rules.md)
- The One Pip Rule: [design/colors/named-rules.md](design/colors/named-rules.md)
- The Lean Forward Rule: [design/typography/named-rules.md](design/typography/named-rules.md)
- The Geist Work Rule: [design/typography/named-rules.md](design/typography/named-rules.md)
- The Readable Field Rule: [design/typography/named-rules.md](design/typography/named-rules.md)
- The One Lift Rule: [design/elevation-depth/named-rules.md](design/elevation-depth/named-rules.md)
- The Kit First Rule: [design/components.md](design/components.md)
- The Reduced Motion Rule: [design/states/motion.md](design/states/motion.md)

## Rule files

- [Overview](design/overview.md)
- [Colors](design/colors.md)
  - [Primary](design/colors/primary.md)
  - [Secondary](design/colors/secondary.md)
  - [Tertiary](design/colors/tertiary.md)
  - [Neutral](design/colors/neutral.md)
  - [The page wash](design/colors/the-page-wash.md)
  - [Named Rules](design/colors/named-rules.md)
- [Typography](design/typography.md)
  - [Hierarchy](design/typography/hierarchy.md)
  - [Named Rules](design/typography/named-rules.md)
- [Layout](design/layout.md)
  - [Public pages](design/layout/public-pages.md)
  - [The staff shell (desktop, from 861px)](design/layout/the-staff-shell-desktop-from-861px.md)
  - [The sidebar](design/layout/the-sidebar.md)
  - [The staff shell on a phone or small tablet (up to 860px)](design/layout/the-staff-shell-on-a-phone-or-small-tablet-up-to-860px.md)
  - [The design site (design.alrahmahcomplex.or.tz)](design/layout/the-design-site-design-alrahmahcomplex-or-tz.md)
- [Elevation & Depth](design/elevation-depth.md)
  - [Shadow Vocabulary](design/elevation-depth/shadow-vocabulary.md)
  - [Named Rules](design/elevation-depth/named-rules.md)
- [Shapes](design/shapes.md)
- [Components](design/components.md)
  - [Buttons](design/components/buttons.md)
  - [Inputs](design/components/inputs.md)
  - [Choices](design/components/choices.md)
  - [Guided form](design/components/guided-form.md)
  - [Cards](design/components/cards.md)
  - [Lists](design/components/lists.md)
  - [Chips](design/components/chips.md)
  - [Notes](design/components/notes.md)
  - [Figures](design/components/figures.md)
  - [Sheets and dialogs](design/components/sheets-and-dialogs.md)
  - [Menus and popovers](design/components/menus-and-popovers.md)
  - [Top bar parts](design/components/top-bar-parts.md)
  - [Toasts](design/components/toasts.md)
  - [Confetti](design/components/confetti.md)
  - [Brand top bar](design/components/brand-top-bar.md)
  - [Offer and price (Admission form)](design/components/offer-and-price-admission-form.md)
  - [Seat map](design/components/seat-map.md)
  - [Icons](design/components/icons.md)
  - [Illustrations](design/components/illustrations.md)
- [States](design/states.md)
  - [Loading](design/states/loading.md)
  - [Empty](design/states/empty.md)
  - [Finished](design/states/finished.md)
  - [Error](design/states/error.md)
  - [Motion](design/states/motion.md)
  - [App icon](design/states/app-icon.md)
- [Behaviours](design/behaviours.md)
  - [Copy, share, download and drafts](design/behaviours/browser.md)
  - [Formatting](design/behaviours/formatting.md)
  - [Lists and pages](design/behaviours/lists-and-pages.md)
  - [Saving and lookups](design/behaviours/saving-and-lookups.md)
  - [Sheets, focus and timing](design/behaviours/sheets-and-focus.md)
- [Do's and Don'ts](design/dos-and-donts.md)
  - [Do:](design/dos-and-donts/do.md)
  - [Don't:](design/dos-and-donts/dont.md)
