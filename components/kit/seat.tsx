"use client"

import { useId, type ButtonHTMLAttributes, type CSSProperties, type Ref } from "react"

import { cn } from "@/lib/utils"

import "./seat-map.css"

// The Seat (#581, prototype "Class Seat Map" v23): a desk with the
// Admission Number on it, digits only, and a small chair under it. Four
// kinds; a padlock on the desk's top right corner marks a Taken seat whose
// whole fee is paid. Every colour is written inline as a token, so the same
// shapes draw the screen's desks and the Class picture, which is turned into
// an image outside the page's stylesheets.

export type SeatKind = "empty" | "occupied" | "booked" | "taken"

/** One desk: its kind, the Admission Number on it (digits only) and whether its whole fee is paid. */
export type SeatInfo = { kind: SeatKind; number?: string; locked?: boolean }

/** The desk is 56 x 42 and the chair 30 x 8.5, in a 60 x 72 box; the padlock reaches above it. */
export const SEAT_VIEW_BOX = "0 -12 60 72"

const LOOK: Record<SeatKind, { fill: string; line: string; ink: string }> = {
  empty: { fill: "var(--gf-paper)", line: "var(--gf-indigo)", ink: "var(--gf-indigo)" },
  occupied: { fill: "var(--gf-orange-tint)", line: "var(--gf-orange)", ink: "var(--gf-orange-deep)" },
  booked: { fill: "var(--gf-green-tint)", line: "var(--gf-green)", ink: "var(--gf-green)" },
  taken: { fill: "var(--gf-green)", line: "var(--gf-green)", ink: "var(--gf-paper)" },
}

const SANS = 'var(--font-sans), "Geist", system-ui, sans-serif'
const SHACKLE = "M5.5 11.5V7a4.5 4.5 0 0 1 9 0v4.5"
const none = { fill: "none" } as const

/** An id that SVG's url(#…) accepts. */
export function useSvgId(): string {
  return `kit${useId().replace(/[^\w-]/g, "")}`
}

/** The padlock's gradients; `id` names them `${id}-gold` and `${id}-metal`. */
export function PadlockDefs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-gold`} x1="0" y1="10" x2="0" y2="23" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: "var(--gf-lock-gold-1)" }} />
        <stop offset=".55" style={{ stopColor: "var(--gf-lock-gold-2)" }} />
        <stop offset="1" style={{ stopColor: "var(--gf-lock-gold-3)" }} />
      </linearGradient>
      <linearGradient id={`${id}-metal`} x1="4" y1="0" x2="16" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0" style={{ stopColor: "var(--gf-lock-metal-1)" }} />
        <stop offset=".45" style={{ stopColor: "var(--gf-lock-metal-2)" }} />
        <stop offset="1" style={{ stopColor: "var(--gf-lock-metal-3)" }} />
      </linearGradient>
    </defs>
  )
}

/**
 * The Seat padlock, in its own 20 x 23 box: a white halo so it reads on any
 * desk, the metal shackle, the yellow body and the keyhole. `transform`
 * places it. A drawing with many padlocks draws `PadlockDefs` once and
 * passes `sharedDefs`.
 */
export function Padlock({ id, transform, sharedDefs }: { id: string; transform?: string; sharedDefs?: boolean }) {
  return (
    <g transform={transform} data-padlock="" style={{ filter: "var(--gf-lock-shadow)" }}>
      {!sharedDefs && <PadlockDefs id={id} />}
      <path d={SHACKLE} style={{ ...none, stroke: "var(--gf-paper)", strokeWidth: 6.4, strokeLinecap: "round" }} />
      <rect x="1" y="10" width="18" height="13" rx="3.2" style={{ fill: "var(--gf-paper)", stroke: "var(--gf-paper)", strokeWidth: 2.8 }} />
      <path d={SHACKLE} style={{ ...none, stroke: "var(--gf-lock-edge)", strokeWidth: 4 }} />
      <path d={SHACKLE} style={{ ...none, stroke: `url(#${id}-metal)`, strokeWidth: 2.6 }} />
      <path d="M6.2 7.4a3.8 3.8 0 0 1 2.6-3.9" style={{ ...none, stroke: "var(--gf-paper)", strokeWidth: 0.8, strokeLinecap: "round", opacity: 0.85 }} />
      <rect x="1" y="10" width="18" height="13" rx="3.2" style={{ fill: `url(#${id}-gold)`, stroke: "var(--gf-lock-rim)", strokeWidth: 1 }} />
      <rect x="2.8" y="11.4" width="14.4" height="2.6" rx="1.3" style={{ fill: "var(--gf-paper)", opacity: 0.45 }} />
      <circle cx="10" cy="15.8" r="1.9" style={{ fill: "var(--gf-lock-hole)" }} />
      <rect x="9.15" y="16.2" width="1.7" height="4.3" rx=".85" style={{ fill: "var(--gf-lock-hole)" }} />
    </g>
  )
}

/** On the desk the padlock sits on the top right corner, a little past the edge, clear of the number. */
export const PADLOCK_ON_DESK = "translate(46.5 -11) scale(.93)"

export type SeatShapesProps = SeatInfo & {
  /** Names the padlock's gradients; needed when `locked`. */
  id: string
  /** The number's size in the seat's own units; the classroom sets it through `--kit-seat-n` when left out. */
  numberSize?: number
  /** Where the padlock goes, when not on the desk's corner. */
  padlock?: string
  /** The drawing holds `PadlockDefs` for `id` once. */
  sharedDefs?: boolean
}

/** The seat's shapes, in the 60 x 72 box of `SEAT_VIEW_BOX`, for an `<svg>` or a `<g>` of a larger drawing. */
export function SeatShapes({ kind, number, locked, id, numberSize, padlock = PADLOCK_ON_DESK, sharedDefs }: SeatShapesProps) {
  const look = LOOK[kind]
  const shape: CSSProperties = { fill: look.fill, stroke: look.line, strokeWidth: 1.5 }
  return (
    <g data-kind={kind}>
      <rect x="2" y="2" width="56" height="42" rx="8" style={shape} />
      <rect x="15" y="49" width="30" height="8.5" rx="3" style={shape} />
      {number && (
        <text
          x="30"
          y="28.6"
          textAnchor="middle"
          style={{
            fill: look.ink,
            fontFamily: SANS,
            fontWeight: 700,
            fontSize: numberSize ?? "var(--kit-seat-n, 14.5px)",
            letterSpacing: numberSize ? "-0.3px" : "var(--kit-seat-n-track, -0.3px)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {number}
        </text>
      )}
      {locked && <Padlock id={id} transform={padlock} sharedDefs={sharedDefs} />}
    </g>
  )
}

/** A seat as a picture only, for a key or a count. */
export function SeatDrawing({ kind, number, locked, className }: SeatInfo & { className?: string }) {
  const id = useSvgId()
  return (
    <svg viewBox={SEAT_VIEW_BOX} aria-hidden="true" className={cn("kit-seat-svg", className)}>
      <SeatShapes kind={kind} number={number} locked={locked} id={id} />
    </svg>
  )
}

export type SeatProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> &
  SeatInfo & {
    /** What a screen reader hears: the kind, the number, whether it is fully paid. */
    label: string
    /** The seat whose popover is open; an uncontrolled kit `Popover` marks its trigger itself. */
    on?: boolean
    ref?: Ref<HTMLButtonElement>
  }

/** A desk as a button, such as the trigger of a kit `Popover` that says who sits there. */
export function Seat({ kind, number, locked, label, on, className, type = "button", ...props }: SeatProps) {
  return (
    <button type={type} aria-label={label} data-on={on || undefined} className={cn("kit-seat", className)} {...props}>
      <SeatDrawing kind={kind} number={number} locked={locked} />
    </button>
  )
}
