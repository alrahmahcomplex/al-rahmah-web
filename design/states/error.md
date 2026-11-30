### Error
- A failed read inside a page is a `bad` note in plain words that say what to do: "Leads could not be loaded. Try again in a moment."
- A staff page that fails to render shows `app/staff/error.tsx` in the stage: "This page could not be shown", Try again, Back to the staff area, and "Reference: …" (the error digest). Never show the error's own message.
- A missing record shows `app/staff/not-found.tsx`.
- Public `app/not-found.tsx` and `app/error.tsx` say it in Swahili and English at once, with one orange way home.
