import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * A plain list of short lines in a sheet or a card (#508 gap 2): 14px, the
 * lines 6px apart, in the colour around it. `indent` sets it 20px in;
 * `bullets` adds a disc to each line, 20px in. Interviews' Send results and
 * Other interviews, and Import current students' check.
 */
export function PlainList({ indent, bullets, className, ...props }: HTMLAttributes<HTMLUListElement> & { indent?: boolean; bullets?: boolean }) {
  return <ul {...props} className={cn("kit-plainlist", className)} data-indent={indent ? "" : undefined} data-bullets={bullets ? "" : undefined} />
}
