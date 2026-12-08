### Copy, share, download and drafts
- Copy, open WhatsApp, save a file and keep a draft with the shared helpers. Do not write these in a screen.
- `copyWithToast(text, copied, failed)` from the kit copies and says so in a toast. It gives true when it copied. Where a refused copy needs more than a toast, such as selecting the text, use `copyText(text)` from `lib/clipboard.ts`: it gives false when the browser refuses.
- A send that ends in WhatsApp opens its tab inside the click with `openBlankTab()`, so no pop-up blocker stops it. Once the server answers, `sendTab(tab, link)` points the tab at the link. It gives false when the browser blocked the tab, and the screen then shows the link or opens it itself. Both come from `lib/new-tab.ts`.
- `whatsAppShareHref(text)` from `lib/whatsapp.ts` is the wa.me link where the sender picks the chat. For a family's own number, and a length check, use `buildWhatsAppLink`.
- `downloadCsv(fileName, text)` from `lib/download.ts` saves a CSV built in the browser, with the byte-order mark Excel needs for accents. `saveFile(blob, fileName, wait)` saves any other file.
- A form's draft lives in the tab's sessionStorage, through `readTabItem`, `writeTabItem` and `removeTabItem` from `lib/tab-storage.ts`. It dies with the tab. With storage blocked or full, the form carries on without a draft.
