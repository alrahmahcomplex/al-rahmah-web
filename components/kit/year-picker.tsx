import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

import { Button } from "./button"
import { Field, type FieldProps } from "./field"

import "./kit.css"

/**
 * The year box (#508 step 1): a compact box 8rem wide with the year centred,
 * and a small ghost button beside it that opens the year. Put it in a GET
 * form; Enter in the box opens the year too. Name the box with aria-label,
 * and pair an `invalid` box with a FieldError linked by aria-describedby.
 */
export function YearPicker({
  button = "Open year",
  className,
  ...field
}: Omit<FieldProps, "size" | "width" | "icon" | "unit" | "unitAt" | "alignStart" | "alignEnd"> & {
  /** The button's words. */
  button?: ReactNode
}) {
  return (
    <div className={cn("kit-yearrow", className)}>
      <Field size="compact" width="year" inputMode="numeric" placeholder="Year" {...field} />
      <Button type="submit" variant="ghost" size="small">
        {button}
      </Button>
    </div>
  )
}
