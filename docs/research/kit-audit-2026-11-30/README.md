# Kit audit, 30 November 2026

Research only. This branch is never merged.

The owner asked for every live screen to be checked against the design kit, so the kit can be corrected to match production (30 Nov 2026). Five agents read the code at `c775e152` (main, v0.185.1) and wrote these reports.

| File | What it covers | Findings |
|---|---|---|
| `area-1-shell-frontdesk.md` | The staff shell, Home, check-in, Register students, family | 68 |
| `area-2-admissions.md` | Applicants and the record, Interviews, Follow-ups, Re-applications, Reopenings | 75 |
| `area-3-referrals-money-admin.md` | Agents, Promo codes, Group links, Fees, Seats, Discounts, Reports, Roles, Audit | 84 |
| `area-4-public-agents-auth.md` | The agents' app, Discount code pages, sign-in, the Admission form, landing page, shared pieces | 84 |
| `axe-root-causes.md` | The cause and the smallest fix of each nightly axe finding in seven kit parts | 9 |
| `all.json` | The four areas' findings as one list: `area, id, name, verdict, nearest, size, screens, files` | 311 |

Each finding has a verdict: `new-part`, `variant` (a kit part needs one more option), `use-kit` (a hand-made copy of a part the kit has), `behaviour`, `kit-override`, `not-catalogued`, `layout-part` or `old-part`. `nearest` is the catalogue id of the closest kit part (`lib/design-site/catalog.ts`).

Counts: variant 83, new-part 63, use-kit 58, behaviour 54, kit-override 24, not-catalogued 13, layout-part 10, old-part 6. Sizes: S 236, M 72, L 3. About 270 are distinct once the same gap seen in two areas is counted once.

The owner's summary page, with the proposed order of work and the open decisions: <https://claude.ai/artifact/1eYV2b6GJT4XQWLVBuYzCi>. The prototype of the axe fixes: <https://claude.ai/artifact/CSuD5efypCqYLQ5ENbALRS>.

The line numbers in the reports are those of `c775e152`. Check a finding against the code before acting on it.
