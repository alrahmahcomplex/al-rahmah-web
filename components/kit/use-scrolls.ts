import { useEffect, useState } from "react"

/**
 * Whether the body is taller than its box. Only then is it in the tab order, so the keyboard can
 * scroll it; a body that fits, or holds nothing (a confirmation whose words are all in the hint),
 * is skipped and Tab goes on (#375). A sheet's body and a filling card's body share this rule.
 */
export function useScrolls(body: HTMLElement | null) {
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    if (!body) return
    // Exact: a body one pixel taller than its box still scrolls, so it stays reachable.
    const check = () => setScrolls(body.scrollHeight > body.clientHeight)
    check()
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check)
    const watch = () => {
      if (!resize) return
      resize.disconnect()
      resize.observe(body)
      for (const child of Array.from(body.children)) resize.observe(child)
    }
    watch()
    // Content added, removed or changed anywhere inside (an inline editor opening, a list
    // loading inside a wrapper of fixed height) can change the height without resizing a watched box.
    const mutate = new MutationObserver(() => {
      watch()
      check()
    })
    mutate.observe(body, { childList: true, subtree: true, characterData: true })
    return () => {
      resize?.disconnect()
      mutate.disconnect()
    }
  }, [body])
  return scrolls
}
