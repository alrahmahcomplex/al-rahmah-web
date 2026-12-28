### Empty
- A line illustration at 150px: `search` when nothing matches, `done` when nothing is due, `inbox` when no request waits, `notfound` when a page is not there.
- A 15px Slate Ink title that says why it is empty.
- A Slate Quiet line that says how to get something back.
- At most one action. A list that is empty only because of its search or filters may instead show its two text links, Clear the search and Clear filters, side by side (`clear`), each only while it has something to clear.
- It stands where the list would be, inside the same card.
- Plain, specific words: "No applicant matches. Clear the filter to see everyone."
- Where a picture won't fit, the title alone as one 14px Slate Quiet line (`size="line"`, the Quiet text style): the bell's "Nothing is waiting.", a search's no match under its box, the no match in a guided list (the Discount code list, centred; the school and region lists), and a record's "No follow-up scheduled." A screen never writes its own grey "nothing yet" line.

**Not found** (#509)
- For a page or record that is not there: the Empty state with the `notfound` picture, in a card.
- Title: "This page does not exist." Line: "The link may be wrong or out of date."
- One action: **Go back, or Home** (Buttons).
- The public site's not-found page keeps its own card: the picture, the Swahili and English words, the button, and Staff sign-in under the card.
- An invite link that is used or out of date takes the same picture in place of the logo, the title "This invite link has expired" and **Go to sign-in** as the orange button.
- An expired reset link asks for an email, and a screen with a field takes no picture.

**No access** (`NoAccess`, school split, prototype v6)
- For a page or data the person's role can't see. It replaces "This page can't be found", "Not available to your role" and empty states that blame the data.
- The Empty state with the `locked` picture. Title: "You don’t have access to applicants." Line: who gets the request, "Send request to IDRISA MOHAMED to get access."
- One orange Small **Request access**. Once sent, a ghost Small **Request sent** with a check, not pressable, and the line "Sent to IDRISA MOHAMED. This opens once your role has access."
- After a decline, the line "IDRISA MOHAMED declined on 2 Dec." and the orange button reads **Request again**.
- The page keeps its title. Its count, actions, search and filters go, so nothing wrong or empty shows.
- A page a role can't open at all (Audit and Staff and roles for someone who manages no one, Reports, and every other page behind a permission) has no request to send. The line says who to ask, "Your role doesn’t include it. Ask an Admissions Manager if you need it.", and a ghost Small **Back to Home** takes its place.
