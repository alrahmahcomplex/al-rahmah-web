"use client"

import { useSyncExternalStore } from "react"

const noSubscribe = () => () => {}

/**
 * False on the server and in the first paint that matches it, true once the
 * page runs in the browser (kit inventory #508, step 4). For a part that
 * needs `window`, or a portal, and must not differ from the server's HTML.
 */
export function useInBrowser(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false)
}
