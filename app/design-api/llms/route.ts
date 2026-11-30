import { checkDesignKey } from "@/lib/design-site/access"
import { DOCS_UNREADABLE, findDocs, noDoc, openDoc, withLinkHelp } from "@/lib/design-site/docs"

// llms.txt (design docs, 29 Nov 2026): the design docs for an AI that can only
// open a link, one small page at a time. The password comes in the link
// (?key=), the owner's choice: the pages hold no family data. No ?path= gives
// the start page; ?path=<path> one page it names; ?find=<words> a search.
// design. serves it at /llms.txt.

export const dynamic = "force-dynamic"

const HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" }

const REFUSALS = {
  wrong: [401, "This link needs the design site's password: add ?key=<the password> to it."],
  tries: [429, "Too many wrong passwords. Wait 10 minutes, then try again."],
  unset: [503, "The design site isn't set up yet."],
} as const

export async function GET(request: Request) {
  const url = new URL(request.url)
  const access = await checkDesignKey(url.searchParams.get("key"), request.headers)
  if (access !== "open") {
    const [status, message] = REFUSALS[access]
    return new Response(message, { status, headers: HEADERS })
  }
  try {
    const find = url.searchParams.get("find")?.trim()
    if (find) return new Response(await findDocs(find), { headers: HEADERS })
    const path = url.searchParams.get("path") ?? ""
    const doc = await openDoc(path)
    if (!doc) return new Response(await noDoc(path), { status: 404, headers: HEADERS })
    // The start page says how to open the paths; the other pages stay as small as they are.
    return new Response(doc.path === "" ? withLinkHelp(doc.text, url.origin) : doc.text, { headers: HEADERS })
  } catch (error) {
    // A page that cannot be read (a rule file missing from the deployment): say so in words, not a bare 500.
    console.error("design docs: a page could not be read", error)
    return new Response(DOCS_UNREADABLE, { status: 500, headers: HEADERS })
  }
}
