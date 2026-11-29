import { DESIGN_COOKIE } from "@/lib/design-site/cookie"

// Locks the design pages in this browser again (the design docs, 29 Nov
// 2026): the lock pill's form posts here, and the answer clears the cookie
// and sends the browser back to the page it was on, now behind the lock
// screen. A form and not a server action: the browser leaves the page in one
// step, so no link on it is fetched after the cookie has gone. Locking needs
// no password: it only takes access away. It does need to come from this
// site's own page, as a server action's post does: another site's form would
// otherwise lock a visitor's browser.

/** The page to go back to: a path on this site, or the first page. */
function backTo(asked: FormDataEntryValue | null | undefined): string {
  return typeof asked === "string" && /^\/(?!\/)[\w\-./]*$/.test(asked) ? asked : "/"
}

/** Whether the post comes from a page of this site: the browser says so in Origin, or in Sec-Fetch-Site. */
function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin")
  if (origin) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  return request.headers.get("sec-fetch-site") === "same-origin"
}

export async function POST(request: Request) {
  if (!fromThisSite(request)) return new Response("Lock this browser from the design site's own page.", { status: 403, headers: { "Cache-Control": "no-store" } })
  const form = await request.formData().catch(() => null)
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : ""
  return new Response(null, {
    status: 303,
    headers: {
      Location: backTo(form?.get("next")),
      "Set-Cookie": `${DESIGN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
      "Cache-Control": "no-store",
    },
  })
}
