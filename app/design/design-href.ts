"use client"

import { useSyncExternalStore } from "react"

const noSubscribe = () => () => {}
const browserBase = () => (window.location.pathname === "/design" || window.location.pathname.startsWith("/design/") ? "/design" : "")

/**
 * Where the design pages live in this browser: "" on design.alrahmahcomplex.or.tz,
 * which serves them at its root, "/design" on localhost and Previews. The
 * pages are static, drawn once with "/design"; the browser's own address
 * takes over once the page is live, so hydration matches.
 */
export function useDesignBase(): string {
  return useSyncExternalStore(noSubscribe, browserBase, () => "/design")
}


/**
 * The address of the design page on screen, for an example whose links come
 * back to its own page (?tab=, ?filter=). Drawn with "/design"; the browser's
 * own address takes over once the page is live.
 */
export function useDesignPage(): string {
  return useSyncExternalStore(noSubscribe, () => window.location.pathname, () => "/design")
}
