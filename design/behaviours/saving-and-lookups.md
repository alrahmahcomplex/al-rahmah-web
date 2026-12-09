### Saving and lookups
- A save goes through a Server Action. The request can be lost on the way: the connection drops, or no reply comes. The save may still have gone through.
- Wrap the action in `orLost(action, lost)` from `lib/save.ts`. A request that throws gives `lost`, the save's own refusal.
- A lost save never says it failed. It says to check: `SAVE_LOST` is "The change could not be confirmed. Check your connection, reload the page and see whether it was saved."
- A save with its own words keeps them, such as a payment that is safe to send again: "Check your connection and press Confirm payment again; it won't be recorded twice."
- A lookup as the person types uses `useLatestAnswer(key, ask, load, lost, delay)` from the kit. It asks once `key` has stayed the same for `delay` ms.
- A slower answer to an earlier key never replaces the answer to the latest one. While no answer has come for the current key, it gives `undefined`: show "Checking…" or "Finding…".
- The code checks on the student's record and on Promo codes, the families a discount change moves, and Check-in's family lookup wait 300 ms.
- A public form sends only with a security check token: `TurnstileWidget` (`components/kit/turnstile-widget.tsx`, imported from its own path) draws Cloudflare's check and stays hidden until it needs a click. Before sending, each form checks for `cf-turnstile-response` and calls `reveal()` when it is missing. Used by /apply, sign-in, Forgot password and the agent sign-up.
- A save that changes a row on screen at once and puts it back if refused uses React's `useOptimistic`. Used on one screen: Promo codes (Pause and Resume).
