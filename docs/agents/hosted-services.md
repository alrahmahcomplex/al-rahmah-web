# Hosted services

Checking production, a Vercel Preview or a dashboard (GitHub, Supabase, Vercel) is the agent's job. The human has signed in to every service this project uses in the in-app browser. It keeps those sessions for every agent session, even when no tab is open, so having no tab open never blocks you:

1. Open the page's URL in the in-app browser yourself and see whether it is signed in.
2. If it isn't, try the other ways in first: reload, open the service's sign-in page (a kept session often signs straight back in), try another page of the same service, or wait and retry after a rate limit or outage. Where the task allows it, check the same fact with `gh` or an API that already has credentials.
3. Ask the human only once you have shown that they must act, for example to type a password or a 2FA code. Ask in one message (`AskUserQuestion` in Claude Code) that says what you tried, the one thing they need to do and the link. Wait until they say it is done, then open the page again.
4. Report what the page shows.

A missing session is never a reason to hand the check itself to the human. Their calls are destructive changes, and the merges [Releasing → When to merge](releasing.md#when-to-merge) leaves to them.

## Hosted setup

The hosted Supabase project is `al-rahmah-web`, linked to this repo. The human owns every change below; an agent asks for it and says why.

- **Migrations** reach the hosted database when their PR merges to `main`, through the Supabase GitHub integration. The agent confirms each version during the migration confirmation step in [Releasing](releasing.md).
- **Two hosts, one app** (#497). `alrahmahcomplex.or.tz` is the public site: the landing page and the Admission form. `portal.alrahmahcomplex.or.tz` is the Admissions Portal: `/staff`, `/auth` and `/discount-code`, each with everything under it. Both are domains of the same Vercel project and serve the same deployment. `crossHostRedirects()` in `lib/site-hosts.ts`, used by `next.config.ts`, sends a portal path on the public host to the portal and `/apply` on the portal to the public site, with a 307 that keeps the query (`token_hash` and all), before `proxy.ts` runs. Each bare prefix has its own rule ahead of its `/:path+` rule, so `/staff` reaches the portal in one hop rather than as `/staff/` and a second redirect. Sign-in and its reset pages moved from `/login` to `/auth` (slice C): `movedSignInRedirects()` sends `/login`, `/login/forgot-password` and `/login/reset-password`, and the older `/discount-code/sign-in`, `/discount-code/forgot-password` and `/discount-code/reset-password`, to their `/auth` address with a 307 that keeps the query, on every host. On the public host `crossHostRedirects()` sends them, and an invite or reset link on the root, straight to the portal's page in one hop. The portal's `/` opens `/auth`, after the site-root invite and reset rules. Only those two hosts match; localhost, Previews and `*.vercel.app` serve every page on one host. `referralLink` always names the public site's `/apply`, and invite, set-password and reset links always name the portal (`publicSiteOrigin` and `portalOrigin`). Session cookies belong to the host they were set on, so everyone signed in once more after the move. The portal domain needs a DNS record at the registrar (nameservers `ns1`/`ns2.microsafi.com`), which only the owner can reach; Vercel → Project → Settings → Domains shows the record it expects and whether it is valid.
- **Functions region** is `dub1` (Dublin), set by `regions` in `vercel.json`, so functions run next to the Supabase project in eu-west-1. Hobby allows one region. Check it under Vercel → Project → Settings → Functions after the deploy that adds it; a region changed in the dashboard is overridden by `vercel.json` on the next deploy.
- **Cached public pages.** `/`, `/apply` and `/auth/forgot-password` are prerendered once per language state and served from Vercel's cache; rewrites in `next.config.ts` pick the copy from the `lang` cookie before any function runs ([ADR 0006](../adr/0006-public-pages-are-prerendered-per-language-state.md)). `/` and `/apply` are served on the public host, `/auth/forgot-password` on the portal. On its production host each answers `X-Vercel-Cache: HIT` (or `PRERENDER` on the first request after a deploy) with no `dub1` hop in `X-Vercel-Id`, with no cookie, `lang=en` and `lang=sw`. The sign-in (`/auth`), reset, invite, Discount code and `/staff` pages render per request and answer `private, no-store`; never give them a shared cache header.
- **Web Analytics and Speed Insights** count real visitors' page views and page speed through `<VercelInsights />` in `app/layout.tsx` (`components/vercel-insights.tsx`). Both were turned on in the Vercel project on 2026-11-10 (Project → Analytics and Project → Speed Insights), and each starts recording with the first deploy after that. If one is turned off, its script request (`/_vercel/insights/script.js` or `/_vercel/speed-insights/script.js`) returns 404, which is harmless. Both send only the page's address as `lib/insights-url.ts` allows: no query string or fragment, and record ids masked as `[id]`. Query strings carry sign-in link tokens, Discount codes and the names staff search for, so keep `beforeSend` on both components. `beforeSend` can't reach the referrer, so `next.config.ts` sends `Referrer-Policy: strict-origin` on every page: the next page learns the site, never the full address.
- **Vercel** needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in both Production and Preview. Next.js bakes `NEXT_PUBLIC_*` values in at build, so a changed value takes effect only after a redeploy. A Preview without them serves 500 on `/staff` and `/auth`, and `before-and-after` then captures error pages.
- **The first staff member** is the **Super Admin** (#237). Migration `20261130990300_super_admin_role.sql` creates the role and its one holder's staff record, Al-Rahmah Complex, with no login, so no SQL step is needed; `20261204130900_super_admin_email.sql` sets its email to `marketing.alrahmah@gmail.com` (owner decision of 2026-11-09). That migration fails if an Auth user other than the holder's own login already uses that address, so check Authentication → Users before it merges. It changes only the staff record: a login already linked to the holder keeps its old address until it is changed in Authentication → Users. Invite that email under Authentication → Users; the sign-up trigger accepts it because the record is active and has no account yet. The link lands on the site root, which forwards it to `/auth/confirm`. No other role exists yet (#241). The Super Admin signs in, opens Staff and roles, creates **Admissions Manager** from its template under New role, and invites the Manager into it. They create Admissions Staff, Accountant and the other roles from their templates the same way, in any order; a role from a template joins the managed set of the role that should manage it. A second Super Admin, or a change to the holder's name or email, needs a reviewed migration that lifts the freeze triggers by name.
- **`public.rls_auto_enable()`** exists on hosted and nowhere else. Supabase made it, not a migration: it is the helper behind "enable RLS automatically on new tables", returns `event_trigger`, and the `ensure_rls` event trigger fires it. Postgres refuses a direct call to an event-trigger function. `20261208990100_advisor_tidy_ups.sql` takes its execute grant from `public`, `anon` and `authenticated` so the Security Advisor stops flagging it, and leaves the function and its trigger alone. Locally and on CI the step does nothing.
- **Staff invites** from Staff and roles need, on the hosted project: custom SMTP (Authentication → SMTP Settings, with a verified sending domain; the built-in sender reaches only the project's team), the Site URL set to production, Redirect URLs allowing `/auth/confirm` on production (see Redirect URLs below), the email templates below, and a named secret key. Vercel needs that key as `SUPABASE_SECRET_KEY`, unprefixed, in Production and Preview. Without the key the Manager's invite still creates the staff record, reports that the email wasn't sent, and offers Resend invite.
- **Agent invites** (#191) use the same key and SMTP. Redirect URLs must also allow `/discount-code/set-password` and, for every password reset, staff's and agents' (#265), `/auth/reset-password` (`/login/reset-password` before #497 slice C), both on production only. Supabase sends an address missing from the list to the Site URL, where the link fails.
- **Redirect URLs** (Authentication → URL Configuration) hold exact production addresses and nothing for Previews. Owner decision, 2026-11-08 (#269). Every link the app sends names the portal (#497):
  - `https://portal.alrahmahcomplex.or.tz/auth/confirm`
  - `https://portal.alrahmahcomplex.or.tz/discount-code/set-password`
  - `https://portal.alrahmahcomplex.or.tz/auth/reset-password`

  These three exact entries were added on 2026-11-20 in slice C. The list also keeps `https://portal.alrahmahcomplex.or.tz/`. On 2026-11-21 (owner decision 57, #497 slice D) four entries were removed: `https://alrahmahcomplex.or.tz/**`, `https://portal.alrahmahcomplex.or.tz/**`, `https://al-rahmah-web.vercel.app` and `https://al-rahmah-web.vercel.app/**`. Before that the list held all eight. Afterwards `curl -s -o /dev/null -w '%{redirect_url}' "https://<project>.supabase.co/auth/v1/verify?token=x&type=recovery&redirect_to=<address>"` (and `type=invite`) still answered with each of the three addresses above, while a public-host or `al-rahmah-web.vercel.app` address fell back to the Site URL. Supabase Auth also accepts any path on the Site URL's own host, so a portal path passes whatever the list says. This decides only where Supabase sends a new link. The invite and recovery templates print the destination into the email itself, so an email already sent opens the host and path it contains: a public-host address still reaches its page through the redirects to the portal, and a `*.vercel.app` one opens that deployment. An address the list refuses at send time falls back to the Site URL root, and the root rules in `next.config.ts` forward an invite or reset from there. **Rollback:** add the four entries back under Authentication → URL Configuration → Add URL. Removing or adding an entry is the owner's call. Don't add `https://*-<vercel-team>.vercel.app/**` back, or any narrower Preview wildcard. Vercel builds those addresses from the team slug and hands out unused `*.vercel.app` aliases first come, first served ([generated URLs](https://vercel.com/docs/deployments/generated-urls), [`vercel alias`](https://vercel.com/docs/cli/alias)). Nothing stops another team from taking `anything-<our-slug>.vercel.app`. In [Supabase's redirect matching](https://supabase.com/docs/guides/auth/redirect-urls) `*` matches any run of characters other than `.` and `/`, so the wildcard would accept that stranger's host. A reset link sent there hands the stranger the token, and one hand-solved CAPTCHA is enough to send one, since Supabase doesn't check which form a token came from. Reset and invite links sent from a Preview land on the Site URL and fail. Test those flows locally, where Mailpit catches the email (`e2e/staff-password-reset.spec.ts`, `e2e/agent-password-reset.spec.ts`), not on a Preview.
- **Sign-ups stay off.** "Allow new users to sign up" (Authentication → Sign In / Providers) is OFF on hosted, as `enable_signup = false` in `supabase/config.toml`. The lead turned it off on 2026-11-21 (it had been on) and checked it after a reload. Every login is made by the app (invites, and from #503 agent self-confirm through the admin API), never by a public sign-up, so it stays off when the phone provider is turned on (#503 slice 2).
- **Email templates.** `supabase/templates/invite.html` (Invite user) and `supabase/templates/recovery.html` (Reset password) are the source of truth, with their subjects in `supabase/config.toml`. Each branches on `user_metadata.kind = "agent"` for the Discount code wording, Swahili first; staff wording is the default. Every link carries a `token_hash` back to the redirect it was sent with, so one wrong recovery template breaks staff and agent resets alike. Each carries a version marker on its second line (e.g. `al-rahmah-template: invite v5`; the number rises whenever the body changes). Paste both into Authentication → Email Templates whenever either changes, set the same subjects, and check the marker in the hosted editor matches the repo's.

## Auth CAPTCHA

Supabase's CAPTCHA protection (#268) asks for a Turnstile token on password sign-in (`/token` with the password grant), `/signup`, `/recover`, `/resend`, `/otp`, `/magiclink` and `/sso`. It closes the direct `/recover` call with the publishable key, which anyone could send to spend the hourly email limit or aim a reset at any address.

- **Sign-in** puts the Turnstile widget (action `sign-in`) in the `/auth` form and passes its token to `signInWithPassword` as `captchaToken`. Supabase checks it, so the server doesn't call `verifyTurnstile` as well: Cloudflare accepts a token once, and a second check would refuse every sign-in. Without a token the form sends nothing and asks the person to wait. Supabase's `captcha_failed` shows "Ukaguzi wa usalama haukukamilika. Jaribu tena." with the code `captcha_failed`, never "wrong password". Supabase doesn't check a token's action or hostname, so a token earned on another of our forms passes once. Each try still costs a solved check, and the firewall key and token limiter stay.
- **Calls that skip it.** "Umesahau nenosiri?", "Tuma kiungo kipya", staff and agent invites and Send reset link all send with the secret key. Supabase skips the check for a service-role request, and the gateway turns the secret key into one. These forms already check Turnstile on our server, so nothing is checked twice. Using a link (`/verify`), setting a password (`PUT /user`), session refreshes, code exchange, sign-out and `/invite` need no token at all.
- **The secret.** `/auth` uses the same Turnstile widget as the other public forms (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`), so Supabase needs that widget's secret. Vercel already holds it as `TURNSTILE_SECRET_KEY`, and `lib/turnstile.ts` needs it there for the other forms. Paste that same secret into Supabase and keep it in Vercel. Never put it in the repo or a chat. Don't create a second widget for Supabase: its secret can't verify tokens from the `/auth` widget, so every sign-in would fail. Locally, `supabase/config.toml` turns CAPTCHA on with Cloudflare's public always-pass test secret, and test helpers that use the publishable key send Cloudflare's dummy token `XXXX.DUMMY.TOKEN.XXXX`.
- **The app needs the widget from the moment it deploys.** `/auth` sends nothing without a widget token, whatever the Supabase setting. So the widget has to load on every host people sign in on. Cloudflare's widget hostname list must cover both production hosts, `alrahmahcomplex.or.tz` and `portal.alrahmahcomplex.or.tz`. An entry also covers its subdomains ([hostname management](https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/)); the portal is listed by name as well (#497). Separately, `verifyTurnstile` refuses a token whose hostname isn't the request's host. Previews use Cloudflare's always-pass test site key, whose widget gives only the dummy token `XXXX.DUMMY.TOKEN.XXXX`. Previews share the hosted Supabase project, and with the real secret it rejects that token ("Production secret keys will reject the dummy token", [Turnstile testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)). So once CAPTCHA is on, nobody can sign in on a Preview. Owner decision, 2026-11-08: accept that. Check signed-in staff and Discount code screens locally; public pages on a Preview still work. Don't put the real Turnstile keys in Vercel's Preview environment to get it back: Preview hosts aren't under one domain the widget could allow.
- **Go-live order.**
  1. The app that sends the token deploys to production. Before the deploy, check that the widget's hostname list in Cloudflare includes the production host. After it, an agent signs in on production in the signed-in in-app browser. A real sign-in has to succeed. A widget that only shows isn't enough.
  2. The owner opens Authentication → Bot and Abuse Protection, turns on Enable CAPTCHA protection, picks Turnstile, pastes the secret and saves. Turned on before step 1, it locks out every staff member and agent.
  3. An agent checks production again: sign-in works, "Umesahau nenosiri?" sends, and a direct `/recover` with the publishable key and no token gets `captcha_failed`. No hosted doc says the secret key skips the check, so this production check is what proves the reset forms still send.
- **Rollback.** Which fix works depends on how sign-in fails.
  - Sign-in fails with "Ukaguzi wa usalama haukukamilika. Jaribu tena." (`captcha_failed`) after CAPTCHA was turned on. Turn Enable CAPTCHA protection off. Supabase then ignores the token and sign-in works again.
  - The widget never gives a token, so people stay stuck on "Subiri ukaguzi wa usalama ukamilike, kisha uingie." Turning CAPTCHA off doesn't help, because the app refuses to send without a token. Fix the cause first: check the widget's hostname list in Cloudflare and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel, then redeploy. If that can't be done quickly, use Vercel Instant Rollback to the previous production deployment, or revert the PR. If Enable CAPTCHA protection is already on, turn it off first: the previous deployment sends no token, so with CAPTCHA on it would refuse every sign-in too.

## Portal go-live

The order for moving the Admissions Portal to `portal.alrahmahcomplex.or.tz` (#497):

1. **Before the merge.** Add `portal.alrahmahcomplex.or.tz` to the Vercel project (Settings → Domains, Production) and send the owner the DNS record Vercel asks for: on 2026-11-20 a `CNAME` named `portal` with the value `e55b2e68f1617674.vercel-dns-017.com.` Once the owner has added it, Vercel shows the domain as valid with a certificate, and `https://portal.alrahmahcomplex.or.tz/auth` serves the current app's sign-in page. Add the portal Redirect URLs above, and the portal host to the Turnstile widget's hostname list. Until the merge the portal serves every page, like any other host.
2. **The merge.** After the production deploy, check with `curl -sI`:
   - `https://alrahmahcomplex.or.tz/staff` answers 307 to the portal.
   - `https://alrahmahcomplex.or.tz/auth/confirm?token_hash=x&type=invite` answers 307 to the same address on the portal, query intact.
   - `https://portal.alrahmahcomplex.or.tz/` answers 307 to the sign-in page (`/login` then, `/auth` since slice C), and `https://portal.alrahmahcomplex.or.tz/apply?ref=X` answers 307 to `https://alrahmahcomplex.or.tz/apply?ref=X`.
   - `/` and `/apply` on the public host, and the forgot-password page on the portal, still answer `X-Vercel-Cache: HIT` from the second request on (the first after a deploy can be `PRERENDER` or `MISS`).
   - The public `/` shows no failed request or console error in the browser.
3. **A real sign-in** on the portal in the signed-in in-app browser has to succeed. Then check that "Umesahau nenosiri?" sends from the portal and that the Discount code sign-up's Turnstile check passes there.
4. **Rollback.** Vercel Instant Rollback to the previous production deployment, or revert the PR. The previous app serves every page on both hosts, so links already sent to the portal keep working. Leave the domain, DNS record, Redirect URLs and Turnstile hostname in place.
5. **Install only on the portal** (slice B). Only the portal's pages link the manifest and carry the Apple web-app tags (`lib/portal-app.ts`, spread into the top layout of each portal path); `app/layout.tsx` has none, and there is no `app/manifest.ts`, which would link it from every page. On the public host `/manifest.webmanifest` answers 307 to the portal's. After the deploy, check with `curl -sS -D -` (headers and body) that `/` and `/apply` on the public host hold no `rel="manifest"`, no `mobile-web-app-capable` and no `apple-mobile-web-app-` tag and still answer `X-Vercel-Cache: HIT`, and that sign-in and its forgot-password page on the portal hold both; `/staff` holds them once signed in. An app installed from the public site before this keeps opening the public `/`; staff remove it and install the portal.
6. **`/login` becomes `/auth`** (slice C). Sign-in is `/auth`, with `/auth/forgot-password` and `/auth/reset-password`; `/auth/confirm` and `/auth/callback` are unchanged. The manifest's `start_url` is `/auth` and its `id` stays `/`, so an installed app stays the same app. Before the merge, add `https://portal.alrahmahcomplex.or.tz/auth/reset-password` to Redirect URLs: from the deploy on, every reset link names it, and Supabase sends an address missing from the list to the Site URL. After the deploy, set the Site URL (Authentication → URL Configuration) to `https://portal.alrahmahcomplex.or.tz`, then paste the v6 invite and recovery templates, which print `{{ .SiteURL }}/auth` as the sign-in address and take the logo from `{{ .SiteURL }}/email/al-rahmah-logo.png`. Site URL first, templates second, and only once the deploy serves `/auth`, so no email names an address the live app doesn't serve. Before switching, check that the logo answers 200 with an image type on the portal. The Site URL was `https://alrahmahcomplex.or.tz` until 2026-11-20 (lead decision). An invite or reset whose redirect the allow-list refuses, or one sent from the dashboard, lands on the Site URL root, and the root rules in `next.config.ts` forward it to `/auth/confirm` or `/auth/reset-password`. The other templates (Confirm sign up, Magic link, Change email address) link only `{{ .ConfirmationURL }}`, which lands on the redirect the request named or the Site URL root, and the portal's root opens `/auth`; Reauthentication sends only a code. The app sends none of those four: sign-up is off, and it never asks for a magic link or an email change. To roll the Site URL back, set it to `https://alrahmahcomplex.or.tz` again: every path still redirects to the portal. Then check with `curl -sI` that `/login`, `/login/forgot-password` and `/login/reset-password?token_hash=x&type=recovery` answer one 307 to their `/auth` address on the portal from either host, query intact; that `/auth/forgot-password` on the portal answers `PRERENDER` then `HIT`; that `/` and `/apply` on the public host still answer `HIT`; and that a real sign-in on the portal's `/auth` succeeds. Every move is a 307, the old Discount code sign-in addresses included (they were 308 before), so no browser remembers a redirect to a page an older app lacks. **Rollback** (only for a sign-in outage): the app before this PR has no `/auth`, `/auth/forgot-password` or `/auth/reset-password`, so roll back the hosted settings with it. Paste the v5 templates back (`git show 8bee9881:supabase/templates/invite.html` and `recovery.html`) and set the Site URL back to `https://alrahmahcomplex.or.tz`, then Vercel Instant Rollback or revert the PR. Until the app comes back, two kinds of link sent in between land on a missing page: the sign-in address printed in a v6 invite or reset email (`/auth`), and reset buttons, which name `/auth/reset-password`. The person asks again from the restored sign-in page. Invite buttons still work (`/auth/confirm` and `/discount-code/set-password` exist in the older app), and so do reset links that landed on the site root. Leave the added Redirect URLs. **Reset in progress at the deploy:** a reset whose link was spent but whose new password failed to save keeps its retry cookie on `/login/reset-password`, which the browser no longer sends to `/auth/reset-password`. That person asks for a fresh link with "Umesahau nenosiri?".

## Design site

`design.alrahmahcomplex.or.tz` serves the design system (owner, 27 Nov 2026) as docs (29 Nov 2026): the start page (`/design`, which was `/staff/kit`), a page per part (`/parts/<id>`), the rules by section (`/rules/...`), Connect an AI (`/connect`), `/llms.txt` and the MCP server (`/mcp`), from the same Vercel project and deployment as the other hosts. `designRedirects()` and `designRewrites()` in `lib/site-hosts.ts` map its root addresses to `/design`, `/design-api/llms` and `/design-api/mcp`, send its other paths to their own hosts, and send `/staff/kit` from any production host to its root.

- **Domain.** Add `design.alrahmahcomplex.or.tz` to the project (Settings → Domains, Production) and send the owner the DNS record Vercel asks for, as for the portal. The owner adds it at the registrar.
- **Password.** `DESIGN_SITE_PASSWORD`, one shared password the owner chooses, in Vercel's Production environment as a Sensitive variable. The lock screen, `llms.txt?key=` and the MCP server's `Authorization: Bearer` header all take it. `next.config.ts` reads it at build time to make the cookie token the routing layer checks (`lib/design-site/token.ts`), so a new password needs a new deployment; it then locks every browser until it gives the new one. Without it every design page stays locked and llms.txt and the MCP server answer 503. Don't put it in Preview: Previews then show the lock screen, which is fine.
- **Limits.** Five wrong passwords from one address in ten minutes, counted in each server instance's memory, then a wait; the lock screen also counts against the shared `public-forms` firewall rule (Rate limiting below).
- **Check after the deploy:** `curl -sI https://design.alrahmahcomplex.or.tz/` answers 200 with `x-robots-tag: noindex, nofollow` (the lock screen); `curl -s "https://design.alrahmahcomplex.or.tz/llms.txt"` answers 401, and with `?key=` the text; with `?key=` and `&path=parts/buttons/code` the Button's code, which proves the code files went out with the function; a POST to `/mcp` with the Bearer header and an `initialize` message answers `serverInfo.name` `alrahmah-design`; `https://portal.alrahmahcomplex.or.tz/staff/kit` answers 307 to the design site.
- **Rollback:** remove the domain or revert the PR. Nothing else depends on it.

## A copy of the site on another base domain

One build-time setting, `NEXT_PUBLIC_SITE_BASE_DOMAIN`, names the domain a deployment's hosts are built from (`lib/site-hosts.ts`): the public site on the domain itself, the portal on `portal.`, the agents app on `agents.` and the design site on `design.`. Unset or empty, it is `alrahmahcomplex.or.tz`, so production sets nothing. A second Vercel project built from the same repo with `NEXT_PUBLIC_SITE_BASE_DOMAIN=demo.alrahmahcomplex.or.tz` serves `demo.alrahmahcomplex.or.tz`, `portal.demo.…` and `agents.demo.…` with the same redirects, manifests, words and links, each naming its own hosts.

- **Plain domain name only.** No `https://`, path or port. Anything else stops the build, because a typo would put the wrong address in every redirect and every link the app sends.
- **Each deployment knows only its own hosts.** To the copy, the school's hosts are "every other host" (one site, like a Preview), and the other way round. Neither sends a link to the other's hosts.
- **Set it for every environment of the second project** and redeploy after changing it: Next.js bakes `NEXT_PUBLIC_*` values in at build.
- **Kept out of search.** A deployment on any other base domain sends `X-Robots-Tag: noindex, nofollow` on every page, on its own hosts and its `vercel.app` address. Production sends that header only on the design site, as before.
- **Its own Supabase project.** The copy never points at production's database. Its Auth settings mirror the ones on this page with its own hosts: Site URL, Redirect URLs, the Send SMS hook's URL.
- **Email templates.** `supabase/templates/*.html` name the school's portal and agents hosts, because a Supabase template can't read the app's settings. `node scripts/email-templates-for-domain.mjs <base-domain> <folder>` writes both templates for another base domain; paste those into the second project, and run it again whenever a template changes.
- **SMS length.** The approval SMS ends with the agents host and must fit one 160-character message; on `demo.alrahmahcomplex.or.tz` it is 157. A longer base domain needs shorter words first (`tests/unit/site-base-domain.test.ts`).

## Demo sites

A full copy of production with invented data only, for demos and training (owner, 28 Nov 2026). It must look and behave exactly like production: no banner, no "Demo" label, the same app names, icons and manifests. Only the data differs. No row of a real family, student, staff member or agent is ever copied into it.

| | Production | Demo |
|---|---|---|
| Public site | `alrahmahcomplex.or.tz` | `demo.alrahmahcomplex.or.tz` |
| Staff portal | `portal.alrahmahcomplex.or.tz` | `portal.demo.alrahmahcomplex.or.tz` |
| Agents app | `agents.alrahmahcomplex.or.tz` | `agents.demo.alrahmahcomplex.or.tz` |
| Vercel project | `al-rahmah-web` | `al-rahmah-demo` |
| Supabase project | `al-rahmah-web` (`yoxuhbqtqglcvhqxmmnh`) | `al-rahmah-demo` (`biyqegkbqjpvyrxkhvpb`), eu-west-1, Free |

Both Vercel projects build the same repo and branch (`main`), so every merge deploys both and spends two of the day's 100 deployments. The demo project has Preview deployments switched off (`previewDeploymentsDisabled` on the project), so branch pushes cost it nothing. A change to either project's settings is made on that project only; production's two projects were not touched to make the demo.

**Who changes what.** The demo's hosted settings follow the same rule as production's ([Hosted setup](#hosted-setup)): the human owns every change to the demo's Vercel and Supabase projects, and an agent asks for it and says why. The owner approved this setup, and the data script below, on 28 November 2026. An agent runs the data script only when the owner or the lead asks for the demo data to be made or refreshed, and only on the demo project. It is the one case where an agent writes to a hosted database through a dashboard; production's rule in [Releasing](releasing.md#confirm-hosted-migrations) is unchanged.

- **Vercel settings that mirror production:** Node 24.x, functions in `dub1`, Vercel Authentication on every address but the custom domains, the `public-forms` firewall rule (20 per key in 600 seconds, Deny), Web Analytics and Speed Insights on. Its non-secret variables are `NEXT_PUBLIC_SITE_BASE_DOMAIN=demo.alrahmahcomplex.or.tz`, its own `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, production's `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (the same widget: its hostname list covers subdomains of `alrahmahcomplex.or.tz`), `EMAIL_DAILY_CAP`, `STAFF_INVITE_RESERVE`, `AGENT_LINK_PER_EMAIL_LIMIT` and `PUBLIC_EMAIL_HOURLY_BUDGET`.
- **Secrets are the owner's**, added in Vercel as Sensitive, Production: `SUPABASE_SECRET_KEY` (the demo project's own), `BEEM_API_KEY`, `BEEM_SECRET_KEY`, `BEEM_SENDER_ID`, `TURNSTILE_SECRET_KEY`, and the demo's own `OTP_HMAC_SECRET` and `SEND_SMS_HOOK_SECRET`. A redeploy follows any change. Sign-in on the demo's `vercel.app` address fails, as on production's, because the Turnstile widget allows only the school's domain.
- **Migrations reach the demo database the same way as production's.** The Supabase GitHub integration is connected to this repo and `main` on both projects (Project Settings → Integrations → GitHub, "Deploy to production" on). A merge applies its new migrations to both. The one `Supabase Preview` check on the merge commit links to whichever project reported last, so confirm each project under its own Database → Migrations ([Releasing](releasing.md#confirm-hosted-migrations)). The demo project has no `rls_auto_enable()` helper; every table still has RLS from its migration.
- **Auth settings were copied from production's live values on 28 November 2026**, with the demo hosts. Where they differ from a figure elsewhere on this page, production's dashboard is the reference, not this list.
  - Site URL `https://portal.demo.alrahmahcomplex.or.tz`.
  - Redirect URLs, exact and no `vercel.app` entry: `https://portal.demo.alrahmahcomplex.or.tz/`, and on both `https://portal.demo.alrahmahcomplex.or.tz` and `https://agents.demo.alrahmahcomplex.or.tz` the paths `/auth/reset-password`, `/auth/confirm` and `/discount-code/set-password`.
  - Sign-ups off. Email link expiry 86400 s.
  - Rate limits: token verifications 150 and OTPs 150 per 5 minutes, SMS sent 60 an hour.
  - Phone provider on with Confirm phone on, 6 digits, 600 s, and 5 s between sends to one number.
  - The Send SMS hook at `https://portal.demo.alrahmahcomplex.or.tz/api/auth/send-sms`, with a secret of its own.
  - CAPTCHA on with Turnstile. Until the owner pastes the widget's secret, it holds Cloudflare's public always-pass test secret, so it checks nothing.
- **Email needs the owner's SMTP password.** Supabase lets a Free project change its email templates, subjects and hourly email limit only with custom SMTP. Until the owner adds it (Authentication → SMTP Settings), the demo sends Supabase's default emails, to the project's team only, two an hour. After it, paste the templates from `node scripts/email-templates-for-domain.mjs demo.alrahmahcomplex.or.tz <folder>`, set production's two subjects and the limit of 50. Production's Resend key would share its 100 emails a day with the demo.
- **Staff logins** are on the owner's computer, in `Al-Rahmah demo logins.txt` on the Desktop: the Super Admin and one Admissions Manager, Admissions Staff and Accountant, on addresses at `demo.alrahmahcomplex.or.tz` that receive no mail. Their passwords were made in the browser and never passed through a chat or Git.

### Demo data

`scripts/demo-site/demo-data.sql` makes the invented data. Every name is in capitals and every number is invented.

- **Staff and years.** The three roles from their templates and their staff records, and Fee schedules and Academic-year starts for 2026 and 2027.
- **Two agents.** Two Approved Marketing Agents from the agent import, each with no mobile and no email: `ZHM-214` ZUBERI HAMADI MWINYIMKUU and `AAC-000` ADAM AL-RAHMAH COMPLEX. Agent access and self-confirm are on.
- **The agents' students.** Each agent has 32 students on their code. Each student goes through the functions the app calls and is stamped with the day each step would have happened. 2026 has 6 Enrolled and 2 Declined. 2027 has 2 Enrolled, 1 Declined (Did not pass interview), 10 Applied 15 to 40 days ago with no visit, and 11 Interviewed and Passed 8 to 30 days ago with the interview fee Paid and no School-fee payment. So each agent shows 21 reminders. Their families' numbers are `+255 700 000 6xx`.
- **A full 2026 school.** 877 Enrolled students are placed in streams, the agents' 12 among them. The other 865 come through the same functions: the Admission form, a visit for some, the interview and its fee, the result, then School-fee payments. They applied between June and December 2025 and paid by May 2026. Their families' numbers are `+255 700 01x xxx`.
- **2026 streams.** The script shapes them with the Seats screen's functions `open_stream`, `change_stream` and `delete_stream`. Every class has stream A Mixed, except STD 7 (A Boys, A Girls), FORM 1 (A Boys, B Boys, A Girls, B Girls), FORM 2 (A Girls, B Girls, A Boys), FORM 3 and FORM 4 (A Boys, A Girls). A primary stream has 40 places and a secondary stream has 45. The script's header lists the children in each. While the school fills, each stream holds exactly the places it is to fill, so the placement rule puts each child where the plan says. The places go up to 40 or 45 once every student exists. No stream ever holds more children than places.
- **2027 streams, for the bring-up demo.** The script deletes every empty 2027 stream. A class's only stream that still holds a placed child loses its label, so streams brought up from 2026 keep their letters. On the demo that leaves STD 1 and FORM 1, two children each. The script never brings streams up.
- **ZUBERI's sign-in.** The script removes the sign-in on `ZHM-214` once, as the demo Manager, through `remove_agent_sign_in`, the function behind the Agents screen's Remove this sign-in. Email self-confirm stays open. It never removes a sign-in made after any removal.

How it runs:

- **It is not a migration or a seed**, so it never reaches production, a local database or CI. It lives under `scripts/` so the next person can run it again. `tests/unit/demo-data-script.test.ts` holds its guards, its roles, the agents' students and the stream plan.
- **It refuses any other database.** It runs only where the database's comment is `demo-site:biyqegkbqjpvyrxkhvpb` (set once, with `comment on database postgres is '…'`). It never runs where a staff member other than the Super Admin has an address outside the demo domain.
- **Run order.** Run it only when the owner or the lead asks (above), when nobody is using the demo, because it treats every time written while it runs as its own. Paste the whole file into the demo project's SQL editor and run it. Run it again until the first line of its result begins with `DONE`. Each run makes the school's students for about 40 seconds, keeps them, and says how many are left. Locally, filling an empty demo took six runs. A run that fails keeps nothing of its own, so running it again is always safe. The last result also lists every 2026 and 2027 stream with its children and places, each agent's students by year and status, and each agent's reminder count.
- **A later run refreshes the reminders.** It makes nothing twice: it finds each student by the fixed key of the Admission form that made them, so a student staff have renamed is not made again. It moves the agents' Applied and Interviewed students' dates back to 15 to 40 and 8 to 30 days ago. It leaves alone any of them that anyone has touched since: a visit, an interview registration, a changed result or fee, a follow-up, an edit, a request, a payment, a decline or a closure mark. It never moves a family contact that another child now shares.
- **It checks its own dates.** It re-dates only the tables the run wrote to since its last step. At the end it reads every table, and if any time from the run is left, it fails and keeps nothing.
- **To show self-confirm again**, a Manager removes the agent's sign-in on the agent's page.
- **Testing it locally** (under the shared lock in [Parallel work](parallel-work.md)): `supabase db reset --no-seed`, `comment on database postgres is 'demo-site:biyqegkbqjpvyrxkhvpb'`, then create the Super Admin's and the three demo staff's logins. Run the file with `psql -1` until `DONE`. Afterwards, reset the database with its seeds, which also drops the marker.

## Plans, email, rate limits and logs

Checked in the signed-in in-app browser on 2026-11-05. Recheck a value in its dashboard before relying on it. Changes to these settings are the human's to approve, like everything under Hosted setup.

### Plans and accepted risks

Vercel is on Hobby. Supabase is on Free, in eu-west-1. On 2026-11-03 the owner chose to stay on the free plans and accepted these risks:

- **Hobby is for non-commercial use** under Vercel's terms, and a school's admissions site may not qualify.
- **One firewall rule.** Hobby allows one custom rule, so every public form shares `public-forms` and its single threshold. Rate limiting below has the details, including the accepted gap in the sign-in key.
- **Supabase Free pauses an inactive project.** A paused project takes the staff portal, sign-in and every form that writes down until someone restores it from the Supabase dashboard. Check that the project isn't paused before a launch step or after a quiet period.
- **No point-in-time recovery.** A bad migration or deletion can't be rolled back to a moment in time.

### Deployment limit and Previews

Hobby allows 100 deployments every 86,400 seconds ([limits](https://vercel.com/docs/limits)), Production and Preview together. Past that Vercel refuses every deployment, Production included, until the day's window passes. The commit then gets a failed `Vercel` status reading "Deployment rate limited — retry in 24 hours." On 2026-11-12 agent build threads used the whole day by midday, one Preview per push (#370).

- **Agent branches don't deploy.** `git.deploymentEnabled` in `vercel.json` sets `claude/**` and `codex/**` to `false` ([git configuration](https://vercel.com/docs/project-configuration/git-configuration)). Any branch with no rule deploys, `main` included. Vercel matches branch names with minimatch: `claude/**` matches `claude/redesign-r7-fees-seats-329` and `claude/a/b`, but not `main`, `claude`, `claudex/x` or `research/turnstile`. A branch matching a `false` rule and a `true` rule deploys. Never add a rule that could match `main`.
- **A skipped push leaves nothing behind.** It creates no deployment, no `Vercel` commit status and no PR check (checked on #370's own branch). `main` has no branch protection and the Vercel check isn't required, so the PR still merges on `CI complete`.
- **The branch needs the rule in its own tree.** Vercel reads `vercel.json` from the pushed commit. A branch cut before #370 merged keeps deploying on every push until it is rebased onto `main`.
- **A Preview on purpose.** Ask the lead first and say why local checks aren't enough, for example a Lighthouse run or behaviour only the hosted setup has. With a yes, push the commit once to a branch outside the patterns, take the evidence, then delete it:

  ```bash
  git push origin HEAD:preview/<task>
  git push origin --delete preview/<task>
  ```

  Each push to that branch spends one deployment from the shared 100. Open no PR from it. The Preview sits behind Vercel's SSO login.
- **After a merge,** check the production status on the merge commit, as [Releasing](releasing.md#merge-and-tag) says.
- **The alternative** is Vercel Pro, which allows 6,000 a day. The owner chose to stay on Hobby (above), so an agent doesn't propose the upgrade as a fix.

### SMTP

Supabase sends auth email through custom SMTP on Resend, at `smtp.resend.com` port 465.

- **Plan and caps.** resend.com timed out from the agent's machine and network on 2026-11-05, so the Resend plan wasn't seen in its dashboard. Resend's published Free caps are 100 emails a day and 3,000 a month. The day is a UTC calendar day, so it resets at 03:00 EAT. Past the cap Resend refuses the send until the reset. Every recipient counts.
- **Owner decision, 2026-11-05.** The launch sends about 20–30 agent invites, not 100+, so the Free cap is enough. Stay on Resend with no upgrade.
- **Bounces.** Supabase knows only whether Resend accepted the message. Bounces and complaints appear under Emails in the Resend dashboard, on each message. SMTP errors Supabase hits appear in its Auth logs.

### Hosted email settings

All of these live under Authentication in the Supabase dashboard.

| Setting | Where | Value |
|---|---|---|
| Email OTP expiration | Sign In / Providers → Email | 86400 s, which is 24 hours. Set 2026-11-05, was 3600 |
| Rate limit for sending emails | Rate Limits | 50 an hour. Set 2026-11-05, was 30 |
| Minimum interval per user | Rate Limits | 60 s, unchanged |
| IP address forwarding | Rate Limits | Off |

- **Expiry** applies to every email link: invites, password resets, sign-up confirmations and email changes. `otp_expiry` in `supabase/config.toml` matches it. The invite and recovery templates state the 24 hours, and so does `invite_link_lifetime()` in the database, which dates an invite as expired. Change all of them together and paste both templates again.
- **Hourly limit.** It is project-wide and counts every auth email. Keep it at 50, as decided in #268 on 2026-11-08 instead of lowering it. Our own sends add up to exactly that: a 30-invite batch (`BATCH_LIMIT`), the public password-link budget of 15 (`PUBLIC_EMAIL_HOURLY_BUDGET`) and about 5 staff invites, resends and Manager reset links, so 30 + 15 + 5 = 50. A lower limit cuts batches or resets. The outside path that used to spend it, a direct `/recover`, needs a CAPTCHA token now (Auth CAPTCHA above). Fifty is half of Resend's daily 100, so one hour can't spend the whole day. Two busy hours can, which is why agent invites also need a daily budget. Staff invites can still use up the shared hourly limit, and so can anyone spending the public hourly budget; both are accepted risks. Locally `email_sent = 2` has no effect, because Supabase applies it only with custom SMTP, and local mail goes to Mailpit.
- **Minimum interval.** Supabase refuses a second reset or confirmation email to the same address within 60 seconds. Whether it applies the gap to invites sent through the admin API hasn't been checked. Locally `max_frequency` is `1s`, so tests don't wait.

### SMS (Beem, #503)

Agent self-confirm, mobile sign-in resets, the courtesy and approval SMS, the Admission form SMS and interview results send through Beem Africa's send API from the server (`lib/services/sms.ts`). The sender name is **AL-RAHMAH**, registered on the school's bundle (35,302 SMS on 2026-11-21).

| Setting | Where | Value |
|---|---|---|
| `BEEM_API_KEY`, `BEEM_SECRET_KEY`, `BEEM_SENDER_ID` | Vercel, Production only, Sensitive | In place since 2026-11-21. The owner added them; they never pass through chat |
| Daily budget | `sms_settings.daily_budget` | 500 SMS a day, all kinds, counted in SMS parts by the day in Tanzania |
| Confirmation numbers per mobile | `sms_settings.per_mobile_hour`, `per_mobile_day` | 3 an hour, 5 a day; the courtesy and approval SMS count against the budget only |
| Admission form SMS | `sms_settings.form_daily_cap`, `form_per_mobile_day` | Stop once 400 SMS are used that day; 3 a day to one mobile; one per form |
| Result SMS | `reserve_result_sms` | Staff with `results.send`; one send per interview under way at a time; the daily budget only |

- **Only Production has the Beem keys.** Without them `smsSender()` refuses every send (`beem_keys_missing` in `sms_sends`), so a missing key shows as failed sends rather than silence. Local runs and CI's test jobs set `SMS_FAKE=1` for a fake that sends nothing and logs the message. The fake also needs `NEXT_PUBLIC_SUPABASE_URL` on 127.0.0.1 or localhost, so no deployment can use it, whatever its environment variables say. Previews have neither, so SMS fails there.
- **Each SMS part, one place in the budget.** A message must be GSM-7 (`€[]{}^~|\` count two): 160 characters for one SMS, 153 a part once joined. Only the Admission form SMS and the result SMS may take more than one part (up to 4; a form with several students goes as 2, a result as 2). A character outside GSM-7, such as a curly apostrophe, is refused before it is reserved; the Admission form and result SMS drop such characters from names first.
- **Every send is in `sms_sends`** with its kind, mobile, result and Beem's request id. "Sent" means Beem accepted it, not that the phone received it; Beem reports delivery only when asked, at least 5 minutes after sending. A result SMS Beem accepted is the result's release (`result_released` with `sent_through: beem`); one it didn't is `result_sms_failed` in the student's history and no release. A result send whose answer was never recorded stops holding its interview after 5 minutes.
- **The settings are rows, not code.** Change one with a reviewed migration after `set_audit_actor`, like the other settings rows.

#### Phone sign-in and the Send SMS hook (#503 slice 2b)

Supabase Auth makes, stores and expires the reset numbers. It hands every SMS to the app's Send SMS hook, `https://portal.alrahmahcomplex.or.tz/api/auth/send-sms`, which texts only an agent's login, writes the words and sends through Beem with the budget and the log. A phone change (`updateUser({ phone })`) reaches the hook too and is sent nothing. The hook answers 200 when it sends nothing on purpose, so Auth never retries it.

| Setting | Where | Value |
|---|---|---|
| Send SMS hook | Authentication → Hooks → Send SMS, HTTPS | The URL above, enabled. Supabase makes its secret there |
| `SEND_SMS_HOOK_SECRET` | Vercel, Production only, Sensitive | The hook screen's secret, `v1,whsec_…`. Without it, or with a wrong one, the route refuses every request (401) and no reset SMS goes out |
| Phone provider | Authentication → Sign In / Providers → Phone | ON, with **Confirm phone ON** (off, Auth would set a requested phone at once). The hook takes every send, so the SMS provider's own settings are unused |
| SMS OTP | Same screen | 6 digits, expiry 600 seconds |
| Minimum interval per number | Authentication → Rate Limits (or the Phone screen) | 55 seconds: the page's "Tuma tena" countdown is 60 seconds and starts before Auth is asked |
| SMS sent per hour | Authentication → Rate Limits | A project-wide cap above the expected resets; the app's own daily budget and per-mobile limits apply on top |
| Token verifications | Authentication → Rate Limits | Raised from the default (150 per 5 minutes): every check comes from Vercel's addresses, as invite and reset links do. The app checks a Turnstile token before each one |
| Test phone numbers | Authentication → Sign In / Providers → Phone | Empty. The repo's `auth.sms.test_otp` is local only; `config.toml` never reaches hosted |
| Allow new users to sign up | Authentication → Sign In / Providers | OFF; check it again after turning the phone provider on |

Locally, `supabase/config.toml` has the same shape, with a test secret (also in `.env.example`) and one test number, `255799000503`, which takes `246810` and is texted nothing (`auth.sms.test_otp`), for the browser test.

### Invite batch budgets

Agent invite batches (#192) send at most 30 (`BATCH_LIMIT` in `lib/services/agent-invite-batches.ts`), from the hourly limit above. Each batch stops itself after 45 seconds, and the Agents page sets `maxDuration` to 60 seconds. Vercel Hobby allows up to 60 seconds without Fluid compute and up to 300 with it, so 60 holds either way. Change those numbers in the code, together with this paragraph.

The daily budget is configuration. Set both variables in Vercel for Production and Preview, server-only (never `NEXT_PUBLIC_`). Until both are set, Send invites is off and says why.

| Variable | Value | Meaning |
|---|---|---|
| `EMAIL_DAILY_CAP` | 100 | Resend Free's daily cap, above. Change it if the plan changes. |
| `STAFF_INVITE_RESERVE` | 20 | Emails a day kept for staff invites and password resets. |

Agent batches send at most `EMAIL_DAILY_CAP − STAFF_INVITE_RESERVE` agent invite emails a day, 80 with these values. The count comes from the database's agent invite attempts since midnight UTC, Resend's day, which is 03:00 East Africa Time. A failed attempt doesn't count; an attempt cut off mid-send does. Single Send invite and Resend presses, and new invites an agent asks for with "Tuma kiungo kipya", count towards the day too, but only batches stop at the budget. Staff invites and resets aren't counted, which is what the reserve is for.

### Public password-link limits

"Umesahau nenosiri?" and "Tuma kiungo kipya" (#194) are public forms that can send email, so the database counts them too. Each request that passes Turnstile and the firewall goes into `agent_link_requests`, which holds only a SHA-256 hash of the email and the time, and drops rows older than an hour on every write. A request is refused when the email already has `AGENT_LINK_PER_EMAIL_LIMIT` requests in the last hour, or the whole project has `PUBLIC_EMAIL_HOURLY_BUDGET`. Both count every request, whether or not the email has an account, so the limits never tell a stranger which emails do. A repeat for the same email within 60 seconds, which Supabase's gap would refuse anyway, gets the usual reply and isn't counted. Both limits hold even when the firewall check fails open.

Set both in Vercel for Production and Preview, server-only. A missing value, or one that isn't a whole number, falls back to the default below, never to no limit.

| Variable | Default | Meaning |
|---|---|---|
| `AGENT_LINK_PER_EMAIL_LIMIT` | 3 | Requests per email per hour. Supabase's 60-second gap per address also applies to resets. |
| `PUBLIC_EMAIL_HOURLY_BUDGET` | 15 | Public requests per hour for the whole project. With a 30-invite batch it leaves 5 of Supabase's 50 an hour for staff invites. |

Only an Approved agent who isn't switched off or retired gets an email: a reset if they have joined, a new invite if the school has invited them before and they haven't joined. Everyone else, and a send that fails, gets the same reply; the send happens after the reply, and its result is recorded in `agent_events` (kind `reset`, or `invite` with no staff member). Nothing is counted or sent while agent access is off. Two requests at the same moment can both take the last place under a limit; the hourly email limit still holds. Anyone can spend the public budget with made-up emails, which then refuses resets until the hour passes; that is the accepted risk named under Hourly limit.

### Rate limiting

**The firewall rule.** `public-forms` is under Firewall → Rules in the Vercel project. The `@vercel/firewall` condition matches rate-limit ID `public-forms`. It uses a fixed window of 600 seconds, the longest the dashboard allows. The dashboard shows the keys as "API controlled", because the app supplies them. `checkRateLimit` reports a request as limited only when the firewall answers 429 or 403.

| Setting | Value |
|---|---|
| Window | 600 seconds, fixed |
| Requests per key | **20**, decided by the owner on 2026-11-06. Was 5 |
| Action | **Deny**, decided by the owner on 2026-11-06. Was Log |

The owner makes both changes in the Vercel dashboard; until they confirm them there, the live rule is still 5 per key with Log. Under Log the firewall records requests over the limit and refuses none. Twenty in 10 minutes per key is generous on purpose, so a parent who retypes a Discount code or resends the Admission form is never blocked once the rule denies.

Because one rule has one threshold, each form gets its own allowance through its key. `lib/rate-limit.ts` builds the keys:

| Form | Key | State |
|---|---|---|
| Admission form submission | `admission:<ip>:<contact hash>` | Live |
| Discount-code check on the Admission form | `code-check:<ip>` | Live |
| Agent registration | `agent:<ip>` | Live |
| Sign-in, staff and agents (`/auth`) | `sign-in:<ip>:<email hash>` | Live (#191; staff added in #264) |
| Agent reset ("Umesahau nenosiri?") | `agent-reset:<ip>:<email hash>` | Live (#194) |
| "Tuma kiungo kipya" on an expired link | `agent-new-link:<ip>:<email hash>` | Live (#194) |
| The design site's lock screen, every try | `design-unlock:<ip>` | Design site |
| A wrong key at llms.txt or the MCP server | `design-key:<ip>` | Design site |

A hash is the first 32 hex characters of the SHA-256 of the trimmed, lowercased value, never the value itself. The contact is the parent's phone from the Admission form, in one form however it was typed (`0700 000 900` and `+255 700 000 900` give the same hash). With it in the key, families sending the form from one shared connection each get their own 20 tries. A form whose phone can't be read falls back to `admission:<ip>`. The code check stays IP-only: a code in the key would give each code its own allowance and let one IP try every code, so it relies on the higher threshold instead.

Sign-in and agent reset keep the IP plus an email hash. Since #264 one sign-in form serves staff and agents, so both share the `sign-in` key. Sign-in is sized for shared school Wi-Fi, where many people share one IP: each person gets 20 tries in 10 minutes rather than 20 for the whole school. The same key lets one IP try any number of different addresses. #191 accepts that gap rather than adding an IP-only sign-in key, because Hobby has one rule and so one threshold, and an IP-only key at 20 would lock out a school's Wi-Fi. Supabase's token limiter (below) still bounds password guessing from Vercel as a whole, and a limited try never reaches Supabase. A limited sign-in shows "Majaribio ni mengi mno. Subiri dakika chache, kisha ujaribu tena." ("Too many attempts. Wait a few minutes, then try again."), not the wrong-password message. Reset also relies on Turnstile, Supabase's 60-second gap per address, the public reset counter and the project-wide hourly budget for public emails, so it is still limited if the firewall check fails open.

**Supabase sees Vercel's IP, not the user's.** The app calls Supabase Auth from the server, and IP address forwarding is off. On 2026-11-05 a failed sign-in on a Preview with a placeholder address reached the Auth logs from an AWS address, where Vercel runs its functions, not the tester's Tanzanian ISP address. Supabase's per-IP limits therefore count all users together, for as long as their requests leave Vercel from the same address.

The per-IP limiters, from [Supabase's rate-limit docs](https://supabase.com/docs/guides/auth/rate-limits) and the [Auth token handler](https://github.com/supabase/auth/blob/master/internal/api/token.go#L44-L63):

| Limiter | Endpoints | What the app sends there from Vercel | Limit |
|---|---|---|---|
| Token | `/token`, for password, refresh-token, ID-token and PKCE grants | Every password sign-in (`signInWithPassword`), every session refresh, and the code exchange when a reset link lands on `/auth/callback` (`exchangeCodeForSession`) | 150 per 5 minutes |
| Sign-ups and sign-ins | `/signup`, `/recover`, `/resend`, `/magiclink`, `/otp`, `PUT /user` | Setting the password when an invite or agent reset link is used (`updateUser`), and agent resets (`resetPasswordForEmail`, #194). Planned: OTP or magic-link requests | 30 per 5 minutes |
| Verification | `/verify` | Submitting the invite form on `/auth/confirm`, `/discount-code/set-password` or `/auth/reset-password` (`verifyOtp`) | 30 per 5 minutes |

The docs give each of these a burst of up to 30. Each limiter is a bucket that holds 30 requests and refills at its rate, so the token bucket regains one request every 2 seconds and the other two regain one every 10 seconds. Supabase's docs list the sign-ups and sign-ins endpoints as one limiter; in the current Auth source each endpoint has its own bucket with that limit, so resets and resends don't use up each other's allowance. Session refreshes run only on the server, because the app never uses the browser client. A reset link's own `/verify` hit comes from the user's browser, so it counts against their IP. Invites go through the admin `/invite` endpoint, which has no per-IP limiter; the hourly email limit above caps them.

Thirty password sign-ins at once, at a launch meeting say, empty the token bucket. Anyone who signs in or refreshes a session in the next couple of seconds gets a 429; after that sign-ins get through at one every 2 seconds. That is enough for a 20–30 agent launch if people retry after a few seconds, but the burst has no margin: wrong passwords count too, and 30 invite acceptances use the whole Verification and `PUT /user` bursts. An attacker can block it: a burst of 30 wrong passwords, then one every 2 seconds, keeps the bucket empty, which stops every sign-in and session refresh leaving Vercel from that address, staff included. The other limiters run out sooner: 30 reset requests, 30 resends or 30 invite acceptances in a burst, then one every 10 seconds. Sign-in, reset and invite pages must show their own 429 message rather than "wrong password" or "link expired". Supabase can count the real user IP if IP address forwarding is turned on and the server's Auth calls use the secret key and forward the client's IP. That is a code change, and it hasn't been made.

### Logs

| Service | Retention on the current plan |
|---|---|
| Vercel runtime logs | 1 hour. 12 hours and 1 day need Pro; longer ranges need Observability Plus. |
| Supabase logs, including Auth | 24 hours. Longer ranges are locked on Free. |
| Resend | Not seen; see SMTP. |

Investigate a failed invite or sign-in within the hour on Vercel and within a day on Supabase. The lasting record is in the database: `audit_log`, and the agent events the launch adds.
