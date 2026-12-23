import { isArranging } from "./table-arrange"

/**
 * Why a cell is red, said beside it on hover and while the keyboard is on it
 * (#811, decision 5), so a row never grows. The words are the cell's own
 * `data-why`, which it also gives a screen reader. Under the cell, or over it
 * at the foot of the window; Escape, scrolling or a drag hides it.
 */
export function showReasons(scroller: HTMLElement): () => void {
  const stop = new AbortController()
  const { signal } = stop
  const tip = document.createElement("div")
  tip.className = "kit-st-tip"
  tip.setAttribute("aria-hidden", "true")
  tip.hidden = true
  document.body.append(tip)
  const hide = () => {
    tip.hidden = true
  }
  const show = (event: Event) => {
    const cell = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-why]") : null
    // Chips or the calendar open under the cell take the tip's place.
    const picking = cell?.hasAttribute("data-act") && !cell.querySelector("input")
    if (!cell?.dataset.why || picking || isArranging()) return hide()
    const box = cell.getBoundingClientRect()
    tip.textContent = cell.dataset.why
    // Measured from the window's edge: where it last stood would squeeze it.
    tip.style.left = "0"
    tip.hidden = false
    const below = box.bottom + 6
    tip.style.top = `${below + tip.offsetHeight + 8 > window.innerHeight ? box.top - tip.offsetHeight - 6 : below}px`
    tip.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - tip.offsetWidth - 8))}px`
  }
  scroller.addEventListener("pointerover", show, { signal })
  scroller.addEventListener("pointerleave", hide, { signal })
  scroller.addEventListener("focusin", show, { signal })
  scroller.addEventListener("focusout", hide, { signal })
  scroller.addEventListener("pointerdown", hide, { signal })
  scroller.addEventListener("scroll", hide, { passive: true, signal })
  document.addEventListener("keydown", (event) => event.key === "Escape" && hide(), { signal })
  return () => {
    stop.abort()
    tip.remove()
  }
}
