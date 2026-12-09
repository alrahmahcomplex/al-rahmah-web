### Chips
- One component shows a lead's status wherever staff see it.
- A chip is a 24px pill, 10px side padding, Geist 600 12px.
- Each status has one tint with dark text, all at least 4.5:1.

| Chip | Background | Text |
|---|---|---|
| Applied | `#f1f5f9` | `#314158` |
| Visited | Lavender Whisper | Indigo Deep |
| Interviewed | `#fff4ec` | `#9f2d00` |
| Enrolled, and "ok" tags | `#f0fdf4` | `#016630` |
| Declined, and "bad" tags | `#fef2f2` | `#c10007` |
| Waiting, Not known yet | Orange Tint | Sunrise Deep |
| Inactive (closure) | Paper, thin Indigo Line | `#45556c` |
| Archived (closure) | `#e2e8f0` | `#314158` |
| Line (a time, a search term) | Paper, thin Indigo Line | Rahmah Indigo |
| Boys, who a stream takes | `#e3f0ff` | `#0b4c8c` |
| Girls, who a stream takes | `#fde8f1` | `#9c1c5a` |
| Taken, a seat (#581) | Success Green `#0f7a3d` | White |
| Plain (a year, a count) | `#f1f5f9` | `#314158` |

- The lifecycle colours mean only lifecycle.
- A tag with an icon (`Tag icon`): the icon 14px, 4px from the words, in the tag's own colour, never Rahmah Indigo on a green or red tag.
- Chips side by side sit 6px apart and wrap (`TagRow`): a side sheet's head, a record's title (12px after the name, its "since" line among them), a table's status cell, a page header's facts and an import's summary. A screen never makes its own row of chips. A person's card head (`PersonCardHead`) spaces its chips the same way itself.
- Other tags on a lead (Returning family, Initially declined, Seat priority) use the Line chip, and so does a Mixed stream.
- An interview result is a tag (`ResultTag`): Passed takes the "ok" tag, Conditional the Waiting tag, Failed the "bad" tag.
- A status inside a caption line is a coloured word, not a chip (`StatusWord`): indigo, green for Enrolled, red for Declined.
- Something new on a link has the New badge after its name (`NewBadge`): a tiny orange pill.

**Code in a line** (`CodeText`)
- An agent's or a Promo code that is shown, not typed: mono 600 in Indigo, 0.04em letter-spacing, the size of its line. A code box keeps the field's own look.

**Number in a line** (`NumberText`)
- An Admission Number inside a sentence: 600 tabular figures in the line's own colour, so it stays quiet in a quiet line and red in an error. A link around it keeps its underline.
