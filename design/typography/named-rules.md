### Named Rules
**The Lean Forward Rule.** Exo is always italic. Upright Exo never appears, on any page.
- Check the rendered page: no element whose computed `font-family` starts with Exo has `font-style: normal`.
- Exception: a few small lines on the sign-in, password and Discount code pages still set Exo upright. `scripts/design-lint.mjs` lists them by file and allows no more, until a prototype the owner approves turns them italic.

**The Geist Work Rule.** Typed text, table cells, names, numbers and paragraphs are Geist, upright. Exo never sets a table cell, a field's value or a paragraph.

**The Readable Field Rule.** Text a person types is at least 16px on a phone, so iOS does not zoom.
- The full field is 17px.
- The compact 44px field and the 40px top-bar search are 15px from 861px up and 16px below.
