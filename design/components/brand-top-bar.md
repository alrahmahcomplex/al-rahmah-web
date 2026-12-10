### Brand top bar
- Public form pages (the Admission form and the Discount code pages) open with `BrandTopBar` (`components/brand/`) in a 44px | 1fr | 44px grid.
- Left: the round logo in a 44px circle, linking to alrahmahcomplex.or.tz.
- Middle: the badge, a 44px Rahmah Indigo pill in the Label band style. It reads "AL-RAHMAH SCHOOLS" for parents and "AL-RAHMAH COMPLEX" for code holders. Its text steps down at 380, 330 and 300px.
- Right: the 44px outlined Menu button. Its icon's bottom line turns orange on hover and while the menu is open. Its panel holds the Kiswahili | English control and, where the page has a form, a red "Futa fomu yote" (the kit `MenuDangerRow`, the same row as the account menu's Sign out). It opens the page's Start over sheet, the same one as the round Start over button.
- The page title is an `sr-only` `<h1>`.
- On a first visit (no `lang` cookie) a language card grows out of the Menu button over a frosted indigo backdrop. It waits until the visitor picks a language (a tap outside or Escape leaves it open). Then it shrinks straight back into the button, which pops with an orange ring.
- Sign-in (`/auth`) keeps its own card (`BrandCard`) whose indigo name band is this badge across the card's column (`gf-badge-band`).
- The menu's "Language" name, with the globe, and the line above "Futa fomu yote" are the account menu's `AccountMenuLabel` (`icon="globe"`) and `AccountMenuRule`.
- The language card's title and sentence are `TaskTitle` with its intro; its two picks are the kit's wide Go and Ghost buttons with the chevron.
