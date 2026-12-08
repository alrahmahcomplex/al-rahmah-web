import { describe, expect, it } from "vitest"

// Next.js's own matcher for a rewrite's `has` and `missing` conditions, so the
// test picks a copy the way `next start` does.
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination"
import {
  CACHED_PUBLIC_PATHS,
  languageStateRewrites,
  statePath,
} from "@/lib/language-state"

type Rewrite = ReturnType<typeof languageStateRewrites>[number]

// The first rewrite that matches a request for `path` with this Cookie header.
function copyFor(path: string, cookie: string | undefined): string | undefined {
  const request = { headers: cookie ? { cookie } : {} }
  const match = languageStateRewrites().find(
    (rewrite: Rewrite) => rewrite.source === path && matchHas(request as never, {}, rewrite.has, rewrite.missing) !== false,
  )
  return match?.destination
}

describe("picking a page's copy from the lang cookie", () => {
  it.each(CACHED_PUBLIC_PATHS)("%s: no cookie, English, any other value", (path) => {
    expect(copyFor(path, undefined)).toBe(statePath("first", path))
    expect(copyFor(path, "other=1")).toBe(statePath("first", path))
    expect(copyFor(path, "lang=en")).toBe(statePath("en", path))
    expect(copyFor(path, "lang=sw")).toBe(statePath("sw", path))
    expect(copyFor(path, "a=1; lang=en; b=2")).toBe(statePath("en", path))
  })

  // Before #286 an empty value still counted as a cookie, so no card showed
  // (#292). Next.js's cookie conditions treat an empty value as missing.
  it.each(CACHED_PUBLIC_PATHS)("%s: an empty lang cookie is Swahili with no card", (path) => {
    for (const cookie of [
      "lang=",
      "lang=; a=1",
      "a=1; lang=",
      "a=1;lang=",
      "a=1; lang=; b=2",
      'lang=""',
      // Spaces Next.js's cookie parser trims away.
      "lang= ; a=1",
      'lang="" ; a=1',
      "a=1;lang= ;b=2",
      "a=1; lang =; b=2",
    ]) {
      expect(copyFor(path, cookie), cookie).toBe(statePath("sw", path))
    }
  })
})
