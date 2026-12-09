### Notes
- A note is a 16px-cornered box, 12px × 14px padding, 14px/1.45 text, with a 16px icon at the start.
- Component: `NoticeBox`. Tones: `info` (Lavender Whisper, indigo text), `good` (Green Tint, dark green), `wait` (warm orange tint, dark orange), `bad` (Red Tint, dark red).
- In the staff look (the kit's `Note`) it also has a thin line in its own colour: indigo at 28%, green at 38%, orange at 42%, red at 38% (v38).
- Never filled.
- A note says one thing and what to do about it.
- A note may open with a bold sentence (`title`) that names the thing; the rest runs on after it on the same line, at 400.
- **Status line** (`StatusLine`): how something just went, in one line with no box. An error in Red, a saved or sent message in Green, a warning in Sunrise Deep; 14px, weight 500, a 16px icon (alert, or a tick when saved). Errors are `role="alert"`, saved lines `role="status"`. Centred under a centred card, as on the sign-in pages.
- A saved line stays where the person saved until they leave or change something. It is not a toast.
- Never write a status line by hand in a screen: no screen CSS for its size, weight or colour.
