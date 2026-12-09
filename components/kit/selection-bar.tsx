import type { ReactNode, Ref } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * The bar over a table whose rows are ticked (family SMS prototype
 * KA76QVeYBjdbNQn6RD63t9, screen 5): what is ticked on the left, its bold
 * part in Indigo Night, then the action and Clear, on Lavender Whisper inside
 * a thin indigo line. With `progress` it says how far the action has got,
 * with a bar under it filling indigo, and offers no buttons.
 */
export function SelectionBar({
  children,
  actions,
  progress,
  className,
  ref,
}: {
  /** "<b>3 selected</b> · about 6 SMS", or while it works, "<b>Sending 2 of 6…</b> Keep this page open until it finishes." */
  children: ReactNode
  /** The action, then a ghost Clear. */
  actions?: ReactNode
  /** How many of how many are done; the bar is named by the words. */
  progress?: { done: number; total: number }
  className?: string
  /** For the work that takes the keyboard once its button goes (focusNextFrame); the bar then takes focus without a ring. */
  ref?: Ref<HTMLDivElement>
}) {
  const share = progress && progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0
  return (
    <div ref={ref} tabIndex={ref ? -1 : undefined} className={cn("kit-selbar", className)} role={progress ? "status" : undefined}>
      <span className="kit-selbar-t">{children}</span>
      {actions && !progress && <span className="kit-selbar-acts">{actions}</span>}
      {progress && (
        <span
          className="kit-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          aria-label={`${progress.done} of ${progress.total} done`}
        >
          <i style={{ width: `${share * 100}%` }} />
        </span>
      )}
    </div>
  )
}
