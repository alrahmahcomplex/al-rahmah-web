# Agent workflow: al-rahmah-web

One Next.js app for Al-Rahmah Complex: School Landing Page, Admissions Portal, Referral Tracking System. Claude Code and Codex work here in parallel. Skills use bare names: `/name` in Claude Code, `$name` in Codex.

## Choose the work by risk

State the tier and reason in one sentence, then proceed within the requested scope. Choose by affected behavior, consequences, uncertainty and recovery difficulty. Escalate when discoveries change the risk. A small diff can be sensitive.

| Tier | Applies to | Required approach |
|---|---|---|
| Editorial | Prose, comments or links with no behavior, executable example, policy or permission change | Edit and check the document. No application tests or independent review required. |
| Routine | Bounded UI, bug or feature following established patterns, with easy recovery | Short acceptance criteria, affected checks and one independent review. |
| Sensitive | Auth, RLS, payments, student/family data, migrations, shared contracts, secrets/deployment, CI gates or agent authority | Explicit invariants and failure cases, focused independent review and relevant security/data/policy checks. |
| Architectural | Unsettled design, broad system changes or difficult recovery | Agreed brief and design review before implementation; verify the affected system. |

The tier governs planning, skill use, local checks, evidence, review and completion. The procedures in [Workflow](docs/agents/workflow.md) are authoritative for those stages. Generic skill recipes do not add universal tests, recordings, approval gates or perfect-score loops. Explicit human instructions still take precedence. Runtime CI selection and app release eligibility are separate from the review tier.

## Start and finish

1. **Isolate before editing:** use `new-feature`. Scope-check open PRs with `gh pr list` and `gh pr diff <n> --name-only`; ask on overlapping files. Use your own worktree: Codex `.worktrees/<task>` on `codex/<task>`, Claude's harness worktree on `claude/<task>`. If a ticket exists, claim it with `Claimed by <claude|codex> on <branch>`; skip claimed tickets. A direct human request does not need a new ticket.
2. **Build and verify:** read [Workflow](docs/agents/workflow.md) for the chosen tier. Continue routine implementation and repair without repeated approval, except UI and UX changes (Invariants). Ask when a product decision or material scope change needs the human.
3. **Complete:** follow Workflow's completion checklist through a reviewed PR with the applicable CI green.
4. **Merge:** merge without waiting for the owner once [Releasing → When to merge](docs/agents/releasing.md#when-to-merge) holds, then follow Releasing through housekeeping.

Use `handoff` for an unfinished session, with the tier, current commit, evidence and remaining work.

**Models** for building, review and escalation come from your brief, the owner's current instructions or your memory. When none of these names a model for a job, ask the lead, or the owner if there is no lead, before starting it. Fallback reviewers follow [Workflow → Review and acceptance](docs/agents/workflow.md#review-and-acceptance). Model picks live outside the repo, so the owner can switch models without a docs change.

## Invariants

Next.js App Router with TypeScript, Tailwind v4, Supabase, Vercel and npm.

- Server Actions and route handlers orchestrate. `lib/services/*` owns Supabase/SDK calls and returns `{ ok, data } | { ok: false, error }`; use `code-structure` when changing these boundaries.
- UI and UX changes start as a prototype the owner can click through, and stop there: no app code, commits or PRs for the change until the owner explicitly approves building it. This holds over autonomy, auto-merge and skill instructions. What counts as approval, and the exceptions: [Workflow → UI and UX changes](docs/agents/workflow.md#ui-and-ux-changes).
- Every table has RLS and policies in its creating migration. Schema changes live in `supabase/migrations/` and are tested against local Supabase. Hosted migrations arrive only through the GitHub integration on merge; agents hold no hosted database credentials.
- Student data is split by school (ADR 0011). `staff_classes()` is the gate: the policies read through it, and every security-definer function an API role can execute that reads or writes a student calls `require_lead_access` or `require_class_access`, or filters by `staff_classes()`. Internal helpers that no API role can execute (`flush_seat_queue`, `recompute_lead_fee`) work across schools; their callers check first. The api-surface canary (`tests/integration/api-surface.test.ts`) fails on a function that shows a student of a school the caller can't see, unless its exception list names it.
- Records are deleted only through the delete functions (ADR 0012). A migration that adds a table or column pointing at a student, Marketing Agent, Promo code, fee schedule or WhatsApp group link registers it in `record_delete_tables`; the registry test (`tests/integration/record-delete-registry.test.ts`) fails until it does.
- Service-role and secret keys stay server-only, never in `NEXT_PUBLIC_*`.
- Every part comes from the design kit: screens and prototypes, staff and public, are built only from it, each part looked up in the kit and drawn as it is. Make no new part, and no variation of a kit part, unless the owner explicitly tells you to. When the kit lacks a part, or a kit part doesn't fit, stop and ask the owner before drawing or building anything. With the owner's yes, the new or changed part goes on the prototype's Design system page, then into the kit and its kit page, before a screen uses it. A change is made to the kit part itself, never to a one-off copy ([DESIGN.md](DESIGN.md), The Kit First Rule).
- `proxy.ts` matches only routes reading the staff session: `/staff`, and `/auth` page by page (never the cached `/auth/forgot-password`). Add a route only if it needs that session, so public pages stay up when Supabase is down or misconfigured.
- Real family/student data stays out of Git, PRs and test output. Use seeded fixture data and the seeded test account.
- PRs carry no screenshots, recordings or uploaded files: the PR body states what was checked and the result in words ([Workflow → No files on PRs](docs/agents/workflow.md#no-files-on-prs)).
- Worktrees share one local Supabase and limited memory. Before database resets, integration/e2e tests, builds or a local server for hands-on checks, take the shared lock described in [Parallel work](docs/agents/parallel-work.md). Stop the database only when no other session uses it.
- Leave other agents' branches, worktrees and uncommitted changes untouched. Release housekeeping may remove merged work only after its safety checks. Force-push only your own branch with `--force-with-lease`; regenerate conflicting lockfiles with `npm install`. Stop on a conflict you cannot resolve confidently.

## Read only what the task needs

- **Planning, verification or PR preparation:** [Workflow](docs/agents/workflow.md).
- **Merge or release:** [Releasing](docs/agents/releasing.md).
- **Local database, shared resources or parallel feature slices:** [Parallel work](docs/agents/parallel-work.md).
- **Production, Preview, hosted dashboards or service setup:** [Hosted services](docs/agents/hosted-services.md). Open the URL in the signed-in in-app browser yourself and try every way in before you ask the human to sign in.
- **Business behavior or terminology:** relevant sections of [CONTEXT.md](CONTEXT.md), relevant [ADRs](docs/adr/), and [domain guidance](docs/agents/domain.md).
- **Tickets or triage:** [Issue tracker](docs/agents/issue-tracker.md) and [triage labels](docs/agents/triage-labels.md).

Keep only permanent project material on `main`. Research findings and `prototype` logic demos stay on their own throwaway branches; UI prototypes follow [Workflow → UI and UX changes](docs/agents/workflow.md#ui-and-ux-changes) and are never committed; handoffs use the skill's OS-temp location. Apply `unslop` to human-facing text you write or change.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
