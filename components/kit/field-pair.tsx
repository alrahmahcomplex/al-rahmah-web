import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

/**
 * Two fields side by side that share the row, 8px apart, each as wide as the other:
 * the Month and Year choice lists in a Reports panel's filter. `collapse` puts
 * them one under another under 640px, 12px apart as a form's fields, for two
 * boxes too wide to share a phone's row (Staff and roles' Invite someone).
 */
export function FieldPair({ collapse, className, ...props }: HTMLAttributes<HTMLDivElement> & { collapse?: boolean }) {
  return <div {...props} data-collapse={collapse ? "" : undefined} className={cn("kit-fpair", className)} />
}
