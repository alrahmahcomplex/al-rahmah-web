// The three production hosts (#497, #539). The public site keeps the landing
// page and the Admission form; the Admissions Portal (staff) lives on portal.;
// Discount code holders have their own address and installable app on agents.
// One Next.js app serves all three.
//
// Every other host (localhost, Previews, the production deployment's own
// vercel.app address) is one site serving every page, as before. No rule
// below matches it, and links built for it stay on it.
//
// The hosts are built from one base domain (BASE_DOMAIN below), the school's
// own unless the deployment sets another. Each deployment knows only its own
// hosts: to the demo deployment the school's hosts are "every other host",
// and the other way round.
//
// next.config.ts imports this file, so it uses relative imports only.

import { DESIGN_COOKIE } from "./design-site/cookie"
import { LANGUAGE_STATE_PREFIX, languageRewritesFor, type LanguageRewrite } from "./language-state"

// The school's own domain, and the base every host is built from when a
// deployment names no other.
export const DEFAULT_BASE_DOMAIN = "alrahmahcomplex.or.tz"

// The demo sites' base domain (docs/agents/hosted-services.md, "Demo
// sites"). Only that deployment skips SMS to the demo's invented numbers.
export const DEMO_BASE_DOMAIN = "demo.alrahmahcomplex.or.tz"

// A deployment's base domain, from NEXT_PUBLIC_SITE_BASE_DOMAIN at build time.
// Unset or empty means the school's own domain, so production needs no
// setting. A second deployment of the same app (the demo sites) sets its own,
// such as demo.alrahmahcomplex.or.tz, and serves that domain's hosts instead.
// A value that is not a plain domain name stops the build: a typo here would
// put the wrong address in every redirect and every link the app sends.
export function baseDomainFrom(value: string | undefined): string {
  const domain = value?.trim().toLowerCase() ?? ""
  if (!domain) return DEFAULT_BASE_DOMAIN
  const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
  // A host name holds at most 253 characters, and the longest built from the
  // base puts "portal." (as long as "agents." and "design.") in front of it.
  if (domain.length > 253 - "portal.".length || !new RegExp(`^(?:${label}\\.)+[a-z]{2,63}$`).test(domain)) {
    throw new Error(
      `NEXT_PUBLIC_SITE_BASE_DOMAIN must be a domain name such as demo.alrahmahcomplex.or.tz, with no https://, path or port. It is "${value}".`,
    )
  }
  return domain
}

// Next.js puts a NEXT_PUBLIC_ value into browser code only where it is read
// by its full name, so this line reads it that way.
export const BASE_DOMAIN = baseDomainFrom(process.env.NEXT_PUBLIC_SITE_BASE_DOMAIN)

// This deployment is the demo sites'. Only it offers the staff menu's
// Reset demo; production never does.
export const IS_DEMO_SITE = BASE_DOMAIN === DEMO_BASE_DOMAIN

export const PUBLIC_HOST = BASE_DOMAIN
export const PORTAL_HOST = `portal.${BASE_DOMAIN}`
export const AGENTS_HOST = `agents.${BASE_DOMAIN}`
// The design system (design site, prototype v6): the kit page behind one
// password, llms.txt and the MCP server. One app with the others; its pages
// live under /design, which design. serves at its root.
export const DESIGN_HOST = `design.${BASE_DOMAIN}`

export const PUBLIC_ORIGIN = `https://${PUBLIC_HOST}`
export const PORTAL_ORIGIN = `https://${PORTAL_HOST}`
export const AGENTS_ORIGIN = `https://${AGENTS_HOST}`
export const DESIGN_ORIGIN = `https://${DESIGN_HOST}`

// The design pages' own addresses in the app, and the lock screen any of
// them shows until the browser has given the password.
export const DESIGN_PREFIX = "/design"
export const DESIGN_UNLOCK_PATH = "/design-unlock"
// The design pages design. serves at its root: "" is the start page, then
// the rules and one page per part (the design docs), and Connect an AI.
const DESIGN_PAGES = ["", "/connect", "/rules", "/rules/:path+", "/parts/:part"] as const

// The staff portal's pages: staff screens and sign-in (/auth is shared with
// agents., except /auth/confirm which belongs to staff).
export const STAFF_PATHS = ["/staff", "/auth"] as const
// The agents app's pages: sign-up, set password, and the app screens.
export const AGENT_PATHS = ["/discount-code", "/home", "/students", "/reminders"] as const

// Old addresses of sign-in and its reset pages: /login until #497 slice C
// (staff), and the Discount code pages before one sign-in page for everyone
// (#264, #265; agents). Each goes to its new address on the right host, query
// and all, in one hop, so bookmarks and links in old emails keep working.
const STAFF_MOVED_SIGN_IN_PATHS = [
  { from: "/login", to: "/auth" },
  { from: "/login/forgot-password", to: "/auth/forgot-password" },
  { from: "/login/reset-password", to: "/auth/reset-password" },
] as const

const AGENT_MOVED_SIGN_IN_PATHS = [
  { from: "/discount-code/sign-in", to: "/auth" },
  { from: "/discount-code/forgot-password", to: "/auth/forgot-password" },
  { from: "/discount-code/reset-password", to: "/auth/reset-password" },
] as const

export const MOVED_SIGN_IN_PATHS = [...STAFF_MOVED_SIGN_IN_PATHS, ...AGENT_MOVED_SIGN_IN_PATHS] as const

// An invite or reset link that lands on the site root: one sent with no
// redirect (from the Supabase dashboard, for the first staff member) or
// with one the redirect allow-list refused. Supabase then fills the
// template's {{ .RedirectTo }} with the Site URL. Each goes on to its page,
// query and all, so the home page never reads it.
const ROOT_EMAIL_LINKS = [
  { type: "invite", to: "/auth/confirm" },
  { type: "recovery", to: "/auth/reset-password" },
] as const

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase()
  } catch {
    return null
  }
}

function onProductionHost(origin: string): boolean {
  const host = hostOf(origin)
  return host === PUBLIC_HOST || host === PORTAL_HOST || host === AGENTS_HOST
}

// Which kind of sign-in a host serves (#539): portal takes staff only, agents
// takes Discount code holders only, and every other host serves both.
export type HostAudience = "portal" | "agents" | "both"

export function hostAudience(hostOrOrigin: string | null | undefined): HostAudience {
  if (!hostOrOrigin) return "both"
  const raw = hostOrOrigin.split(",")[0]?.trim().toLowerCase() ?? ""
  if (!raw) return "both"
  const host = raw.includes("://") ? hostOf(raw) : raw.replace(/:\d+$/, "")
  if (host === PORTAL_HOST) return "portal"
  if (host === AGENTS_HOST) return "agents"
  return "both"
}

export function requestHostAudience(headers: Pick<Headers, "get">): HostAudience {
  const forwarded = headers.get("x-forwarded-host")?.split(",")[0]?.trim()
  return hostAudience(forwarded || headers.get("host"))
}

export function allowsSignedInAs(audience: HostAudience, as: "staff" | "agent"): boolean {
  if (audience === "both") return true
  return audience === "portal" ? as === "staff" : as === "agent"
}

// Where a Referral link and its share text point: the Admission form on the
// public site, whichever production host the request came in on. Elsewhere
// the request's own origin, so a Preview hands out Preview links.
export function publicSiteOrigin(requestOrigin: string): string {
  return onProductionHost(requestOrigin) ? PUBLIC_ORIGIN : requestOrigin
}

// Where staff invite and reset links point: the portal, whichever production
// host the request came in on. Elsewhere the request's own origin.
export function portalOrigin(requestOrigin: string): string {
  return onProductionHost(requestOrigin) ? PORTAL_ORIGIN : requestOrigin
}

// Where Discount code invite, set-password, reset and self-confirm links
// point: the agents host from any production host, or the request's own
// origin elsewhere (#539).
export function agentsOrigin(requestOrigin: string): string {
  return onProductionHost(requestOrigin) ? AGENTS_ORIGIN : requestOrigin
}

type HostCondition = { type: "host"; value: string }
type Condition = HostCondition | { type: "query" | "cookie"; key: string; value?: string }

type Redirect = {
  source: string
  destination: string
  permanent: boolean
  has?: Condition[]
}

// Next.js reads a `has` value as a whole-value regular expression.
function onHost(host: string): HostCondition[] {
  return [{ type: "host", value: host.replaceAll(".", "\\.") }]
}

function emailLinkOf(type: string): Condition[] {
  return [
    { type: "query", key: "type", value: type },
    { type: "query", key: "token_hash" },
  ]
}

function prefixRedirects(host: string, origin: string, paths: readonly string[]): Redirect[] {
  return paths.flatMap((path) => [
    { source: path, has: onHost(host), destination: `${origin}${path}`, permanent: false },
    { source: `${path}/:path+`, has: onHost(host), destination: `${origin}${path}/:path+`, permanent: false },
  ])
}

// Checked before every other redirect, and before proxy.ts runs, so each host
// never runs the proxy for another host's paths. Next.js passes the query on
// to the destination, so links in emails sent before a move keep their
// token_hash. Temporary (307): a browser doesn't remember them, which leaves
// a rollback open.
//
// Each old address takes one hop. The bare prefix has its own rule, because
// `:path*` with nothing after the prefix gives /staff/, which Next.js then
// sends on to /staff with a second redirect. Specific moved paths (old
// sign-in addresses, /discount-code/students, root email links) come before
// the general prefix rules so they reach their final address in one hop.
export function crossHostRedirects(): Redirect[] {
  return [
    // Public host: root email links, old sign-in addresses, old students page,
    // then staff paths to portal and agent paths to agents.
    ...ROOT_EMAIL_LINKS.map(({ type, to }) => ({
      source: "/",
      has: [...onHost(PUBLIC_HOST), ...emailLinkOf(type)],
      destination: `${PORTAL_ORIGIN}${to}`,
      permanent: false,
    })),
    ...STAFF_MOVED_SIGN_IN_PATHS.map(({ from, to }) => ({
      source: from,
      has: onHost(PUBLIC_HOST),
      destination: `${PORTAL_ORIGIN}${to}`,
      permanent: false,
    })),
    ...AGENT_MOVED_SIGN_IN_PATHS.map(({ from, to }) => ({
      source: from,
      has: onHost(PUBLIC_HOST),
      destination: `${AGENTS_ORIGIN}${to}`,
      permanent: false,
    })),
    { source: "/discount-code/students", has: onHost(PUBLIC_HOST), destination: `${AGENTS_ORIGIN}/auth?from=moved`, permanent: false },
    ...prefixRedirects(PUBLIC_HOST, PORTAL_ORIGIN, STAFF_PATHS),
    ...prefixRedirects(PUBLIC_HOST, AGENTS_ORIGIN, AGENT_PATHS),
    // Only portal and agents install as apps (lib/portal-app.ts), so the
    // public site serves no manifest of its own.
    { source: "/manifest.webmanifest", has: onHost(PUBLIC_HOST), destination: `${PORTAL_ORIGIN}/manifest.webmanifest`, permanent: false },

    // Portal host: agent paths move to agents in one hop; Referral links go
    // to the public site.
    ...AGENT_MOVED_SIGN_IN_PATHS.map(({ from, to }) => ({
      source: from,
      has: onHost(PORTAL_HOST),
      destination: `${AGENTS_ORIGIN}${to}`,
      permanent: false,
    })),
    { source: "/discount-code/students", has: onHost(PORTAL_HOST), destination: `${AGENTS_ORIGIN}/auth?from=moved`, permanent: false },
    ...prefixRedirects(PORTAL_HOST, AGENTS_ORIGIN, AGENT_PATHS),
    { source: "/apply", has: onHost(PORTAL_HOST), destination: `${PUBLIC_ORIGIN}/apply`, permanent: false },

    // Agents host: staff paths and staff invite confirmation go to portal;
    // Referral links go to the public site; an invite token on root opens the
    // agent set-password page.
    ...prefixRedirects(AGENTS_HOST, PORTAL_ORIGIN, ["/staff", "/auth/confirm"]),
    { source: "/apply", has: onHost(AGENTS_HOST), destination: `${PUBLIC_ORIGIN}/apply`, permanent: false },
    {
      source: "/",
      has: [...onHost(AGENTS_HOST), ...emailLinkOf("invite")],
      destination: "/discount-code/set-password",
      permanent: false,
    },
  ]
}

// The old sign-in addresses on every host where crossHostRedirects didn't
// already move them (the right production host, localhost and Previews).
// Temporary, like the rules above: a browser that remembered a permanent one
// would keep asking for /auth after a rollback to an app without it.
export function movedSignInRedirects(): Redirect[] {
  return MOVED_SIGN_IN_PATHS.map(({ from, to }) => ({ source: from, destination: to, permanent: false }))
}

// The agent dashboard moved from /discount-code/students to /home (#539).
// Portal and public already sent it to agents /auth?from=moved above; on
// agents, localhost and Previews it lands on /home in one hop.
export function movedAgentStudentsRedirect(): Redirect {
  return { source: "/discount-code/students", destination: "/home", permanent: false }
}

// An email link on the root of every other host goes on to its page there.
export function rootEmailLinkRedirects(): Redirect[] {
  return ROOT_EMAIL_LINKS.map(({ type, to }) => ({ source: "/", has: emailLinkOf(type), destination: to, permanent: false }))
}

// Both app hosts open sign-in at their root. Placed after rootEmailLinkRedirects
// in next.config.ts, so an invite or reset link on the root still reaches its
// page first.
export function appRootRedirects(): Redirect[] {
  return [
    { source: "/", has: onHost(PORTAL_HOST), destination: "/auth", permanent: false },
    { source: "/", has: onHost(AGENTS_HOST), destination: "/auth", permanent: false },
  ]
}

// Per-host manifest, icons and cached /auth/forgot-password theme on
// agents.alrahmahcomplex.or.tz (#539). Placed before languageStateRewrites in
// next.config.ts beforeFiles so the public site and staff portal keep their
// own icons and manifest unchanged, and /auth/forgot-password stays static
// (ADR 0006).
export function agentsHostRewrites(): LanguageRewrite[] {
  const agents = onHost(AGENTS_HOST)
  return [
    { source: "/manifest.webmanifest", has: agents, destination: "/agents-manifest.webmanifest" },
    { source: "/favicon.ico", has: agents, destination: "/agents/favicon.ico" },
    { source: "/apple-touch-icon.png", has: agents, destination: "/agents/apple-touch-icon.png" },
    { source: "/icons/:path+", has: agents, destination: "/agents/icons/:path+" },
    ...languageRewritesFor("/auth/forgot-password", (state) => `${LANGUAGE_STATE_PREFIX}/${state}/agents-auth/forgot-password`, agents),
  ]
}

// The design site's moves, checked before crossHostRedirects so /staff/kit
// reaches the design system in one hop:
// - The kit page moved from /staff/kit: from the production hosts to
//   design.'s root, and on localhost and Previews to /design.
// - The design pages' app addresses (/design...) on the other production
//   hosts go to design., and on design. itself to their root addresses.
// - design. serves nothing else: staff and agent pages go to their hosts,
//   the Admission form to the public site.
export function designRedirects(): Redirect[] {
  const others = [PUBLIC_HOST, PORTAL_HOST, AGENTS_HOST]
  const toDesign = (page: string) => (page ? `${DESIGN_ORIGIN}${page}` : `${DESIGN_ORIGIN}/`)
  return [
    ...[...others, DESIGN_HOST].flatMap((host) => [
      { source: "/staff/kit", has: onHost(host), destination: `${DESIGN_ORIGIN}/`, permanent: false },
      { source: "/staff/kit/:path+", has: onHost(host), destination: `${DESIGN_ORIGIN}/`, permanent: false },
    ]),
    ...others.flatMap((host) => [
      ...DESIGN_PAGES.map((page) => ({ source: `${DESIGN_PREFIX}${page}`, has: onHost(host), destination: toDesign(page), permanent: false })),
      { source: DESIGN_UNLOCK_PATH, has: onHost(host), destination: `${DESIGN_ORIGIN}/`, permanent: false },
    ]),
    ...DESIGN_PAGES.map((page) => ({ source: `${DESIGN_PREFIX}${page}`, has: onHost(DESIGN_HOST), destination: page || "/", permanent: false })),
    { source: DESIGN_UNLOCK_PATH, has: onHost(DESIGN_HOST), destination: "/", permanent: false },
    ...prefixRedirects(DESIGN_HOST, PORTAL_ORIGIN, STAFF_PATHS),
    ...prefixRedirects(DESIGN_HOST, AGENTS_ORIGIN, AGENT_PATHS),
    { source: "/apply", has: onHost(DESIGN_HOST), destination: `${PUBLIC_ORIGIN}/apply`, permanent: false },
    // Every other host: the kit page's old address opens the design pages here.
    { source: "/staff/kit", destination: DESIGN_PREFIX, permanent: false },
    { source: "/staff/kit/:path+", destination: DESIGN_PREFIX, permanent: false },
  ]
}

// Before every other rewrite. A design page opens only for a browser whose
// cookie holds the password's token (lib/design-site/token.ts); any other
// gets the lock screen at the same address. Without a password (`token`
// null) every design page is locked. Checked by the routing layer, so the
// pages stay static. Each address has its locked rule before its open one,
// so the result is the same whether rewrites chain or stop at the first
// match. design. serves the design pages at its root, and llms.txt and the
// MCP server beside them; those check the password themselves.
export function designRewrites(token: string | null): LanguageRewrite[] {
  const design = onHost(DESIGN_HOST)
  const unless = token ? { missing: [{ type: "cookie" as const, key: DESIGN_COOKIE, value: token }] } : {}
  const locked = (source: string, has?: HostCondition[]): LanguageRewrite => ({ source, ...(has ? { has } : {}), ...unless, destination: DESIGN_UNLOCK_PATH })
  return [
    ...DESIGN_PAGES.flatMap((page) => [locked(page || "/", design), { source: page || "/", has: design, destination: `${DESIGN_PREFIX}${page}` }]),
    { source: "/llms.txt", has: design, destination: "/design-api/llms" },
    { source: "/mcp", has: design, destination: "/design-api/mcp" },
    locked(DESIGN_PREFIX),
    locked(`${DESIGN_PREFIX}/:path+`),
  ]
}

// design. is kept out of search results.
export function designHostHeaders() {
  return [{ source: "/:path*", has: onHost(DESIGN_HOST), headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }]
}

// A deployment on any base domain but the school's own is a copy of the
// site (the demo sites), so search engines are told to keep every page of it
// out of their results, on its own domain and on its vercel.app address
// alike. The school's own deployment gets no such header.
export function copyDeploymentHeaders() {
  if (BASE_DOMAIN === DEFAULT_BASE_DOMAIN) return []
  return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }]
}
