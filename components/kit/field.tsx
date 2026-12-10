import type { InputHTMLAttributes, ReactNode, Ref } from "react"

import { Icon, type IconName } from "@/components/icons"
import { cn } from "@/lib/utils"

import "./kit.css"

export type FieldSize = "full" | "compact" | "search"

export type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & {
  /** `full` 52px and 17px, `compact` 44px, `search` the 40px top-bar search on Lavender Chrome. */
  size?: FieldSize
  /** A line icon at the start, in Slate Quiet. */
  icon?: IconName
  /** Left-aligned text, for long free text and the search field. Centred otherwise. */
  alignStart?: boolean
  /** Right-aligned figures, for amounts in a column (`FieldTable`). */
  alignEnd?: boolean
  /** A quiet unit inside the box ("TZS", "%"). Not read out: say it in the field's name too ("Amount in TZS"). */
  unit?: string
  /** Where the unit sits: `start` (the default, as "TZS") or `end` (as "%"). A unit at the start takes the icon's place: give one or the other. */
  unitAt?: "start" | "end"
  /** Draws the red outline and sets aria-invalid. Pair it with a FieldError linked by aria-describedby. */
  invalid?: boolean
  /** `code`: a code box, at most 12rem, in capitals with a little letter-spacing; the placeholder stays in ordinary letters. `year`: 8rem, even figures (the YearPicker box). */
  width?: "code" | "year"
  /** A code box at its full width (a Promo code, an agent's code): monospace capitals, the placeholder in ordinary letters. `width="code"` gives the same look at most 12rem wide. */
  code?: boolean
  /** A name in capitals, as a previous school's name: shown in capitals with a little letter-spacing, the placeholder in ordinary letters. Save the value in capitals too. */
  caps?: boolean
  ref?: Ref<HTMLInputElement>
}

/**
 * The pill field (DESIGN.md, Inputs), from the Admission form's FieldInput.
 * No label above it: its words are the placeholder, and it is named by
 * aria-label with the same words, or by the open question's title.
 */
export function Field({ size = "full", icon, alignStart, alignEnd, unit, unitAt = "start", invalid, width, code, caps, className, ref, ...props }: FieldProps) {
  const input = (
    <input
      ref={ref}
      {...props}
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      data-size={size === "full" ? undefined : size}
      data-align={alignStart || size === "search" ? "start" : alignEnd ? "end" : undefined}
      data-width={width}
      data-code={code ? "" : undefined}
      data-caps={caps ? "" : undefined}
      className={cn("kit-field", className)}
    />
  )
  if (!icon && !unit) return input
  return (
    <div className="kit-fieldwrap">
      {icon && <Icon name={icon} />}
      {unit && (
        <span className="kit-unit" data-at={unitAt} aria-hidden>
          {unit}
        </span>
      )}
      {input}
    </div>
  )
}

/**
 * The red line under a field. It folds open when `message` is set, is read
 * out at once (its words come in as an alert), and says what to do. Give the field
 * aria-describedby={id}. `small` is 12.5px and at most 32ch wide, for a
 * table cell (the Apply cells on a re-application).
 */
export function FieldError({ id, message, alignStart, small }: { id: string; message?: ReactNode; alignStart?: boolean; small?: boolean }) {
  return (
    <div className="kit-err" data-open={message ? "" : undefined} data-align={alignStart ? "start" : undefined} data-size={small ? "small" : undefined}>
      <div>
        <p id={id}>
          {message && (
            <>
              <Icon name="alert" size={16} />
              {/* The alert comes with its words, so an empty line is no alert. */}
              <span role="alert">{message}</span>
            </>
          )}
        </p>
      </div>
    </div>
  )
}

export type NamedFieldProps = Omit<FieldProps, "icon" | "alignStart" | "alignEnd" | "size" | "unit" | "unitAt" | "id" | "caps" | "width"> & {
  id: string
  /** One short word, shown inside the box on the left and used as the field's label. */
  name: string
  icon: IconName
  /** `full` 52px, as on the Seats sheets; `compact` 44px, to sit beside 44px boxes. */
  size?: "full" | "compact"
  /** A quiet unit inside the box at its end ("%"). Not read out: say it in the name or the hint if it matters. */
  unit?: string
  /** Words, such as a name, a mobile or an email: the value starts after the name instead of the centre, so a long one fits on a phone. */
  words?: boolean
  /**
   * The locked field (#666 decision 27): why the box can't change, shown
   * under it. The box turns pale with a grey value and the lock at its end.
   * It stays focusable and read-only, so a keyboard or screen reader user
   * reaches it and hears the reason.
   */
  locked?: ReactNode
}

/**
 * The named field (DESIGN.md, Inputs; owner 26 Nov 2026): the pill field
 * with its icon and name inside the box, on the left, so the name stays when
 * the box holds a value. A number or a date stays centred; words start after
 * the name (`words`, #666 decision 26). For a box that opens already filled.
 * Pair it with a hint or FieldError under the box, linked by
 * aria-describedby; a locked box draws its own reason.
 */
export function NamedField({ id, name, icon, size = "full", unit, words, locked, invalid, code, className, ref, ...props }: NamedFieldProps) {
  const whyId = `${id}-why`
  const isLocked = locked !== undefined && locked !== null && locked !== false
  const describedBy = [props["aria-describedby"], isLocked ? whyId : undefined].filter(Boolean).join(" ") || undefined
  const box = (
    <div className="kit-named" data-words={words ? "" : undefined} data-locked={isLocked ? "" : undefined}>
      <Icon name={icon} />
      <label htmlFor={id}>{name}</label>
      <input
        ref={ref}
        {...props}
        id={id}
        readOnly={isLocked || props.readOnly}
        aria-describedby={describedBy}
        aria-invalid={invalid || props["aria-invalid"] || undefined}
        data-size={size === "compact" ? "compact" : undefined}
        data-code={code ? "" : undefined}
        className={cn("kit-field", className)}
      />
      {unit && !isLocked && (
        <span className="kit-unit" data-at="end" aria-hidden>
          {unit}
        </span>
      )}
      {isLocked && <Icon name="lock" className="kit-named-lock" />}
    </div>
  )
  if (!isLocked) return box
  return (
    <div className="kit-locked">
      {box}
      <p id={whyId} className="kit-locked-why">
        {locked}
      </p>
    </div>
  )
}
