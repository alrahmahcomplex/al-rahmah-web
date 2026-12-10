---
bump: patch
---

### IMPROVED

- Every staff field with a hint or an error under it now uses the kit's `FieldGroup`: the applicant record's sheets, Export applicants, Marketing Agents, Promo codes, WhatsApp groups, Seats and Delete records. They look the same.
- The WhatsApp group link form is a kit field stack: the hint and save message sit 6px under the link box (was 10px), and Save link sits 12px under them (was 10px).
- The applicant record's Grant discount, Refuse request, Approve and Reject reopening, Decline, Mark, Adjust payment and father's name sheets stay open with the kit's `busy` while they save, instead of each one guarding by hand.
