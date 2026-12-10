### Hierarchy
| Role | Font | Size and weight | Used for |
|---|---|---|---|
| Page title | Exo italic | 800, 28px/1.15, −0.01em, Rahmah Indigo, `text-wrap: balance` | The one `<h1>` on a staff page. 34px on a narrow centred page such as Today; 24px under 860px (26px on narrow pages). |
| Question | Exo italic | 800, 26px/1.18 | An open question in a guided form, a lifted task card's title, a sheet's title, a finished screen's title. |
| Card title | Exo italic | 800, 17px/1.3, Rahmah Indigo | A card's heading, the bell popover's heading, a guided form's group title (`GuidedHead`). |
| Section title | Exo italic | 800, 15px/1.3, Rahmah Indigo | A section inside a card or sheet ("Student", "Custodian"). |
| Sub-heading | Geist | 600, 15px, Slate Ink | A name over its own questions inside a guided group (`GuidedSubHead`, `.kit-subhead`): one student on the Admission form. |
| Action | Exo italic | 600, 16px (14px small, 18px wide) | Button labels (Go, Ghost, Small, Wide). Filter pills rest in Geist 600 and turn Exo italic only when pressed; chip buttons stay Geist 600 when pressed. |
| Current sidebar item | Exo italic | 700, 13.5px | The one current entry in the sidebar, and a pressed filter pill. |
| Eyebrow | Exo italic | 700, 13px/1, uppercase, 0.06em, Sunrise Deep | A line above a page's first part (`Eyebrow`): Home's date. |
| Sidebar group | Exo italic | 700, 10.5px, uppercase, 0.06em, indigo at 62% | "FRONT DESK", "ADMISSIONS"… |
| Brand title | Exo italic | 800, 11–14px, Rahmah Indigo | "Al-Rahmah Complex" in the sidebar; its size follows the sidebar's width. |
| Label band | Exo italic | 800, 15px, uppercase, 1px | The badge in the brand top bar. |
| Subtitle | Geist | 400, 14.5px, Slate Soft, max 62ch | The line under a page title. |
| Body | Geist | 400, 14px/1.5 staff, 16px public | Reading text. Lines stay under 75ch. |
| Row title | Geist | 600, 14.5px | A name in a list row; 16px in a summary row. |
| Sidebar item | Geist | 500, 13px, Slate Soft | Resting sidebar entries. |
| Table | Geist | 400, 14px; headings 600, 12px, Slate Quiet | Tables. |
| Caption | Geist | 400, 12.5px, Slate Quiet | The second line of a row, a reason under a value. |
| Chip | Geist | 600, 12px | Status and tag chips. |
| Field | Geist | 400, 17px (15px compact) | What people type. |

- Numbers that line up (money, Admission Numbers, times, counts in tables) use `font-variant-numeric: tabular-nums`.
- A screen writes its text with the kit's classes, not its own. Ordinary text has three styles (#508 step 2): `kit-text` for body text (14px/1.5 Ink), `kit-quiet` for quiet text (14px/1.5 Slate Quiet) and `kit-small` for small text (12.5px/1.4 Slate Quiet). Beside them, `kit-strong` for a strong word (600 Ink), `kit-meta` for quiet words inside a line at the line's own size (400 Slate Quiet: "· STD 3" after a name, "· 2 students" after a fee, a cell's "None"), `kit-pre` for a note kept as typed (its line breaks kept, long words broken), `kit-nowrap` for a value kept on one line, `kit-measure` for a quiet line kept to the page header's 62-character reading width (a re-application's notes), `kit-break` for text whose long words break anywhere rather than run past its box (a record's identity on the delete sheet, a file name on the import sheet, a follow-up's reason, an entry in an applicant's Recent activity, a re-application's answers), `kit-num` for numbers that line up. An Admission Number in a record's header is `kit-strong kit-num`.
- The design site keeps its own text in the kit, as it was drawn (owner, 10 Dec 2026): `kit-prose` for a rule's reading text (15px/1.55 Ink, at most 78 characters, bullets 6px apart, code in a Whisper chip), `kit-spec` for a part's spec line under its demo (13px Slate Soft), `kit-reading` for the 16px reading sample, `kit-swatches`, `kit-outs`/`kit-out`, `kit-addr` and `kit-standin` for its swatches, helper outputs, address pill and grey stand-in cards. No app screen uses them.
- An Admission Number shown as the result of a finished task is Exo 800 italic 20px, Rahmah Indigo.
