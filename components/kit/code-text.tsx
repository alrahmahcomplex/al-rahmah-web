import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./kit.css"

/**
 * A code inside a sentence or as a value (#508 step 1): mono 600 in Indigo,
 * a little letter-spacing, the size of its line. An agent's or a Promo code.
 */
export function CodeText({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("kit-code", className)}>{children}</span>
}

/**
 * A number inside a line, such as an Admission Number (#508 step 5–7): 600
 * tabular figures in the line's own colour, quiet in a quiet line and red in
 * an error.
 */
export function NumberText({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("kit-numtext", className)}>{children}</span>
}
