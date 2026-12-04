import { globSync, readFileSync } from "node:fs"

import type { Page, Request } from "@playwright/test"

import { asSystem, secretClient } from "../tests/support/db"
import { SUPER_ADMIN } from "../tests/support/fixtures"

import { signInOnce } from "./log-in"
import { compareOutlines, readOutline, type OutlineNode } from "./skeleton-outline"
import { DEFAULT_FROM, SKELETON_ROUTES, type OutlineRoute, type SeededIds } from "./skeleton-routes"
import { expect, test } from "./staff-test"

// Each staff page's loading skeleton has the page's outline (#510). Shipping
// a page that moves its layout without its loading.tsx fails here
// (design/states/loading.md). The check compares layout class names only
// (e2e/skeleton-outline.ts), never sizes, colours or pixels.
//
// Each test opens the page by a client navigation, as staff do, and holds the
// navigation's request until the skeleton has been read. Nothing waits on a
// clock: the page's prefetch is served whole and the test waits until it has
// finished and the browser is idle, so the router has the skeleton when the
// navigation starts; then the held request is let through.

// Every class name the app's own stylesheets define. Utility classes
// (Tailwind's) are not layout boxes of a page, so they are not compared.
const LAYOUT_CLASSES = new Set(
  globSync("{app,components}/**/*.css").flatMap((file) => [...readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((match) => match[1])),
)

// How long a step may take on a busy machine. Each wait ends as soon as its
// condition holds; none of them sets the order of events, which the held
// navigation does.
const STEP = { timeout: 20_000 }

type NextWindow = { next: { router: { prefetch(href: string): void; push(href: string): void } } }

async function seededIds(): Promise<SeededIds> {
  const client = secretClient()
  const [stream, reApplication] = await Promise.all([
    client.from("streams").select("id").eq("enrollment_year", 2031).eq("class_name", "STD 2").eq("label", "A").single(),
    client.from("re_applications").select("id").eq("lead_id", "1ead0000-0000-4000-8000-000000000301").order("received_at").limit(1).single(),
  ])
  if (stream.error || reApplication.error) throw new Error(`Seeded rows missing: ${stream.error?.message ?? reApplication.error?.message}`)
  return { stream: stream.data.id, reApplication: reApplication.data.id }
}

// Opens `path` from `from` and returns the skeleton the navigation shows,
// then the page once it has loaded.
async function openHeld(page: Page, from: string, path: string): Promise<{ skeleton: OutlineNode; loaded: OutlineNode }> {
  const targetUrl = new URL(path, "http://localhost")
  const target = targetUrl.pathname
  // A request for the target itself: same path and query. A link on the page
  // before can prefetch the same path with another query (Request reopening
  // links to /reopen?source=lead), which the router keeps apart.
  const query = (url: URL) => {
    const params = new URLSearchParams(url.search)
    params.delete("_rsc")
    params.sort()
    return params.toString()
  }
  const targetQuery = query(targetUrl)
  // The target's prefetches still being served, and whether the route's own
  // (not a segment's /_tree) has reached the page whole.
  let serving = 0
  let served = false
  // Served only once the page is done with the response, not when it is
  // handed over: the router can read it only after that. Done is finished or
  // failed: the page often reports a whole-served prefetch as aborted
  // (net::ERR_ABORTED) after reading it. One the router did not read leaves
  // no skeleton, and the test fails; it never passes on one.
  const whole = new Set<Request>()
  const done = (request: Request) => {
    if (whole.has(request)) served = true
  }
  page.on("requestfinished", done)
  page.on("requestfailed", done)
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.goto("about:blank")
  // Listen only after about:blank: a prefetch still in flight from the page before (Home's) must never count as the target's.
  await page.route(
    (url) => url.pathname === target && query(url) === targetQuery,
    async (route) => {
      const headers = route.request().headers()
      if (!headers.rsc) return route.continue()
      if (headers["next-router-prefetch"]) {
        // Served whole, so the router gets each prefetch at once, instead of
        // reading a stream and dropping it once it has read enough.
        serving += 1
        try {
          const response = await route.fetch()
          // A failed prefetch gives the router no skeleton; the poll asks again.
          if (response.ok() && !headers["next-router-segment-prefetch"]) whole.add(route.request())
          await route.fulfill({ response })
        } catch {
          // The page dropped the request first; the router asks again if it needs it.
        } finally {
          serving -= 1
        }
        return
      }
      await held
      await route.continue()
    },
  )

  await page.goto(from)
  await expect(page.locator("main.ns-page [aria-busy=true]")).toHaveCount(0, STEP)
  await page.waitForFunction(() => Boolean((window as unknown as Partial<NextWindow>).next?.router), undefined, STEP)
  // The router has the target's skeleton once a prefetch of it has reached
  // the page, none is still being served, and the browser has finished the
  // work the responses gave it. Until a prefetch has been served, ask again:
  // the router drops one it no longer wants.
  const idle = () => page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => requestIdleCallback(() => resolve()))))
  await expect
    .poll(
      async () => {
        if (!served && serving === 0) await page.evaluate((href) => (window as unknown as NextWindow).next.router.prefetch(href), path)
        // Read before the idle wait, so a prefetch that lands during it still
        // gets a whole idle wait of its own on the next poll.
        const ready = served && serving === 0
        await idle()
        return ready
      },
      { message: `the prefetch of ${target} is served and read`, ...STEP },
    )
    .toBe(true)

  const status = page.locator("main.ns-page [role=status][aria-busy=true]")
  let skeleton: OutlineNode
  try {
    await page.evaluate((href) => (window as unknown as NextWindow).next.router.push(href), path)
    await expect(status).toBeVisible(STEP)
    skeleton = await status.evaluate(readOutline)
  } finally {
    // Never leave the navigation held, even when the skeleton did not show.
    release()
  }
  await expect(page).toHaveURL((url) => url.pathname === target, STEP)
  await expect(status).toHaveCount(0, STEP)
  // Parts that stream in later (the Activity log) draw their own blocks until then.
  await expect(page.locator("main.ns-page .kit-bone")).toHaveCount(0, STEP)
  const loaded = await page.locator("main.ns-page").evaluate(readOutline)
  return { skeleton, loaded }
}

// Data a route row pins its page's state with (`fixture` in
// e2e/skeleton-routes.ts). Each is test data under a fixture name, made once
// and left in place: an import is history, and the database refuses to delete it.
const FIXTURES: Record<NonNullable<OutlineRoute["fixture"]>, () => Promise<void>> = {
  // One agent import, so Import agents shows Earlier imports.
  "earlier-agent-import": () =>
    // Through the database itself: API roles may not write imports.
    asSystem((sql) =>
      sql.query(
        `insert into public.import_batches (kind, file_name, imported_by, row_count, created_count, updated_count, skipped_count)
         select 'agents', 'skeleton-outline-fixture.csv', $1, 1, 0, 0, 1
         where not exists (select 1 from public.import_batches where kind = 'agents' and file_name = 'skeleton-outline-fixture.csv')`,
        [SUPER_ADMIN.id],
      ),
    ).then(() => undefined),
}

let ids: SeededIds | null = null

for (const route of SKELETON_ROUTES.filter((row): row is OutlineRoute => "path" in row)) {
  test(`${route.loading} has its page's outline`, async ({ page }) => {
    test.setTimeout(120_000)
    ids ??= await seededIds()
    if (route.fixture) await FIXTURES[route.fixture]()
    const resolve = (href: OutlineRoute["path"]) => (typeof href === "function" ? href(ids!) : href)
    const path = resolve(route.path)
    const from = route.from ? resolve(route.from) : DEFAULT_FROM

    await signInOnce(page, SUPER_ADMIN.email, SUPER_ADMIN.password)
    const { skeleton, loaded } = await openHeld(page, from, path)

    expect(compareOutlines({ skeleton, page: loaded, layoutClasses: LAYOUT_CLASSES, optional: route.optional })).toEqual([])
  })
}
