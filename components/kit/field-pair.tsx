import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

/**
 * Two fields side by side that share the row, 8px apart, each as wide as the other:
 * the Month and Year choice lists in a Reports panel's filter.
 */
export function FieldPair({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cn("kit-fpair", className)} />
}
