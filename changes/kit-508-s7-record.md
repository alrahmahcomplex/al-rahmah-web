---
bump: patch
---

### IMPROVED

- A value not recorded yet is one quiet line everywhere (the kit's `EmptyValue`). The Family page's Father, the applicant record's Father's full name and the Re-application compare table's "On the application" were a "Not recorded yet" tag. Missing and Not known yet stay tags.
- The applicant record's WhatsApp invitation, result message and SMS now use the kit's message block (`MessageText`), as the agents' app does. The kit's block now keeps a message's line breaks and scrolls inside after 24rem.
- The Sibling group's request sheet shows "If you grant it" in the same box as Edit fee's "Before you save", each child's fee tag on the right. One kit part (`ChangePreview`) draws both.
