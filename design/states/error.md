### Error
- A failed read inside a page is a `bad` note in plain words that say what to do: "Leads could not be loaded. Try again in a moment."
- A staff page that fails to render shows `app/staff/error.tsx` in the stage (`PageError`): "This page could not be shown", Try again and Back to the staff area 10px apart, and "Reference: …" (the error digest) 14px below in 12.5px monospace Slate Quiet. Never show the error's own message.
- A missing record shows `app/staff/not-found.tsx`.
- Public `app/not-found.tsx` and `app/error.tsx` say it in Swahili and English at once, the sentence as the title's intro, with one orange way home. The public error page shows its reference with `ErrorReference`, 14px under Try again.
