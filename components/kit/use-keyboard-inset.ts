import { useEffect, useState } from "react"

export type KeyboardInset = {
  /** How far the on-screen keyboard covers the bottom of the window. */
  cover: number
  /** The height left above it. */
  height: number
  /** How much of the window the keyboard takes; zooming in takes none. */
  taken: number
}

/** Where the on-screen keyboard leaves a dialog to stand while `active`, or null when the browser can't say. A sheet and the Save check share it. */
export function useKeyboardInset(active: boolean): KeyboardInset | null {
  const [inset, setInset] = useState<KeyboardInset | null>(null)
  useEffect(() => {
    const view = window.visualViewport
    if (!active || !view) return
    const update = () =>
      setInset({
        cover: Math.max(0, window.innerHeight - view.height - view.offsetTop),
        height: view.height,
        taken: window.innerHeight - view.height * view.scale,
      })
    update()
    view.addEventListener("resize", update)
    view.addEventListener("scroll", update)
    return () => {
      view.removeEventListener("resize", update)
      view.removeEventListener("scroll", update)
      setInset(null)
    }
  }, [active])
  return inset
}
