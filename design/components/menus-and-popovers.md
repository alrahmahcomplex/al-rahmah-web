### Menus and popovers
- Paper, a thin Indigo Line, 22px corners, the Indigo lift.
- They open from their button's corner in 180ms (scale 0.96 and 6px drop).
- The bell's popover is 340px wide (at most the screen less 32px). It lists new requests as list rows with highlighted icons under a Card title. The rows sit in `PopoverRows`: taller than the window less 160px, they scroll inside the popover and the page under it stays put.
- **Action menu** (`ActionMenu`): the narrow popover, 230px, titled More actions (or Move to… on Staff and roles), holding full-width Small buttons, left-aligned, 6px apart: Ghost, or Bad for one that removes. Each closes the menu before its sheet opens.
- **Filter popover** (`FilterPopover`): the 40px round Filter button, its dot lit while a filter is on, opening the panel's choice lists 12px apart. Each choice applies at once. Two lists that go together, such as a Reports panel's Month and Year, share one row 8px apart, each as wide as the other (`FieldPair`).
- **Words and links in a popover** (`PopoverBody`, a seat on a stream page): tags, a line and text links under the title, left-aligned, 8px apart and 8px under the title, at 13.5px Ink.
- **A popup standing still** (`StillPopup`, the design site only): the popover's look drawn open in place, 288px by 330px, for a picture of a popup such as the value list's.
- **Line at a filter's top** (`PopHead`, Marketing Agents' Discount column): above the filter's list, 14px Ink Soft words with a figure in 600 Ink, a TextLink at the right, 4px inside at the top and sides and 10px at the bottom, and a Lavender Mist line under it, 6px above the list.
