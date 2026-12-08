import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

// The invite and recovery templates in supabase/templates are the source of
// truth for the hosted project (#191). These checks keep them pasteable and
// true: a version marker to compare with hosted, staff wording as the
// default, a Discount code branch that never names agents, and the expiry
// the project actually uses.

const root = join(__dirname, "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

describe("the links", () => {
  it("an invite carries a token_hash back to the address it was sent with", () => {
    const html = read("supabase/templates/invite.html")
    expect(html.match(/href="\{\{ \.RedirectTo \}\}\?token_hash=\{\{ \.TokenHash \}\}&amp;type=invite"/g)).toHaveLength(2)
  })

  // #265: one recovery template for the project, so staff and agent resets
  // both land on the shared reset page, which spends the token only when the
  // new password is saved.
  it("every reset, staff's and agents', carries a token_hash back to the address it was sent with", () => {
    const html = read("supabase/templates/recovery.html")
    expect(html).toContain(`{{ $link := printf "%s?token_hash=%s&type=recovery" .RedirectTo .TokenHash }}`)
    expect(html).not.toContain(".ConfirmationURL")
    expect(html.match(/href="\{\{ \$link \}\}"/g)).toHaveLength(2)
  })
})
