### Top bar parts
- **Bell** (`BellFrame`): a 40px round button with the `bell` icon. Unread requests show the orange pip (`CountPip`) on its top-right corner: a 17px pill, white Geist 700 10.5px number, a 2px white ring. Opening the popover clears the pip. Its one-line states are `BellLine`.
- **The person** (`PersonPill`): a 40px outlined pill: a 30px indigo circle with the initials in Exo 800 italic 12px white, then the name (Geist 600 12.5px) over the role (11px Slate Quiet). An icon can take the initials' place.
- **Account menu** (`AccountMenu`, the agents app): the 40px Menu button opens a 270px menu: the profile row, a Lavender Mist line (`AccountMenuRule`), the language under a quiet name (`AccountMenuLabel`), and Sign out in Red, its icon too (`AccountMenuSignOut`, the kit `MenuDangerRow`).

**Search** (prototype KiK2z8WYtqW3ujuhKijF5u v5; `TopBarSearch`, the box alone `TopBarSearchField`)
- One search for every site: the staff app, the agents app and the design site. Each passes its own words and its own `search` (the staff search; the agent's own students; the kit's parts).
- The 40px top-bar search, 520px wide, "Search a student, an agent code, or something else" on the staff app.
- The words leave room only for what sits at the end: 112px beside the key hint, 44px beside the Clear ×, 20px otherwise.
- At rest the key hint sits 12px inside its right end. Focus hides it. Leaving an empty box brings it back.
- While there are words, the round Clear × (32px, centred in its Lavender Whisper hover circle) takes that place.
- Clicking the box opens nothing. The first letter typed opens the results.
- Leaving the box keeps the words and closes the results. Coming back opens them again. Another page or a reload empties it.
- Shift+S comes to the box (`aria-keyshortcuts="Shift+S"`) whenever focus is not in a text field, a text area, a choice list or editable text, with no Ctrl, Meta or Alt held.
- It is a combobox. The arrows move through the rows (`aria-activedescendant`). Enter opens the active row or the first. Esc clears, then leaves the box. The arrows and Esc are the kit's `searchBoxKey` (Sheets, focus and timing).
- On a phone there is no key hint.

**Key hint** (`KeyHint`, `KeyCap`)
- Each key is a small keycap: 22px tall, 6px corners, Paper, the Line Strong edge with a 2px bottom so it reads as a key, Geist 600 11px Ink Soft.
- A key may start with a 12px icon (`shift`).
- Keys are joined by a quiet "+": [⇧ Shift] + [S].
- Decorative. The control names its shortcut.

**Search results** (`SearchResults`)
- A popover under the box (Menus and popovers), as wide as the box and at least 560px, inside the window (the window less 24px on a phone), scrolling inside.
- `under` opens it straight under its own box instead: as wide as the box, 8px down, at most 440px tall (420px at 860px and narrower). The box and the results share a wrapper with `position: relative`. Used on one screen: Home's Find a family.
- One group per page (on the staff app in the sidebar's order, the page you are on first), or per part group on the design site.
- A group's quiet head: "Applicants · 12" (Geist 600 12.5px), with an "Open in …" link where that page has its own search.
- A group shows 3 rows, then "Show N more" (indigo Geist 600 13px with the `down` icon) for the rest of what came back.
- A row is 52px: the page's icon in a 36px Lavender Whisper disc, the name in Geist 600 14.5px with the matched letters marked (Search match), one quiet 12.5px line, and the page's own tags at its end.
- The row pointed at or moved to takes the Whisper fill. Its disc turns Paper with a thin line, and its icon's detail turns orange.
- A Lavender Chrome foot names the keys in 20px keycaps: ↑ ↓ move, Enter open, Esc close (not on a phone). `keys="wide"` shows it only wider than 860px, as the top bar and Home's Find a family do.
- `trailingOnPhone={false}` leaves out each row's tags at 860px and narrower, as Home's Find a family does.
- While the first search runs: a 14px spinner and "Searching…".
- When nothing matches: the kit EmptyState with its `search` picture, "Nothing matches “…”." and "Check the spelling, or try part of a name or a code."
- Choosing a row opens it where it lives and empties the box.

**Initials disc** (`InitialsDisc`)
- A record's page has its initials in a 48px solid indigo disc beside the title.
