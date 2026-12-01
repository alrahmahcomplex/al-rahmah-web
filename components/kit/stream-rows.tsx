import Link from "next/link"
import type { CSSProperties, ReactNode } from "react"

import { cn } from "@/lib/utils"

import "./seat-map.css"

/**
 * The stream meter (#449; places mark from prototype "Class Over Places" v3):
 * how full a stream is. Within its seats the bar is indigo; full, it turns
 * red; over its seats it runs red to the end and a small white mark shows
 * where its seats end.
 */
export function StreamMeter({ seats, placed, className }: { seats: number; placed: number; className?: string }) {
  const room = Math.max(seats, placed)
  const over = placed > seats
  const width = room ? Math.round((placed / room) * 100) : 100
  return (
    <span className={cn("kit-meter", className)} data-full={(placed >= seats && !over) || undefined} data-over={over || undefined} aria-hidden>
      <i style={{ width: `${width}%` }} />
      {over && seats > 0 && <b className="kit-meter-mark" style={{ left: `${((seats / room) * 100).toFixed(1)}%` } as CSSProperties} />}
    </span>
  )
}

export type StreamRowProps = {
  /** The stream's place in its class, from 1. */
  position: number
  /** The stream's name; the whole row opens `href`. */
  name: string
  href: string
  /** Tags after the name, such as who the stream takes. */
  tags?: ReactNode
  /** A quiet line under the name, such as "26 boys · 14 girls". */
  caption?: string
  seats: number
  placed: number
  /** What the count says: "3 empty", or a tag such as Full or Over by N. */
  count: ReactNode
  /** The quiet line under the count, such as "43 of 40 · at 50". */
  of: string
  /** A button of its own at the row's end, such as the pencil. */
  action?: ReactNode
}

/**
 * One stream on Seats (#449, prototype v42; full and over from "Class Over
 * Places" v3): its place, its name as a link over the whole row, its tags and
 * caption, the stream meter, the count and an action. A full stream, or one
 * over its seats, turns Red Tint. On a phone the meter is left out.
 */
export function StreamRow({ position, name, href, tags, caption, seats, placed, count, of, action }: StreamRowProps) {
  const state = placed > seats ? "over" : seats === 0 || placed >= seats ? "full" : undefined
  return (
    <li className="kit-srow" data-state={state}>
      <span className="kit-srow-pos">{position}</span>
      <span className="kit-srow-name">
        <Link href={href} className="kit-srow-link">
          {name}
        </Link>
        {tags}
        {caption && <span className="kit-srow-cap kit-num">{caption}</span>}
      </span>
      <StreamMeter seats={seats} placed={placed} className="kit-srow-meter" />
      <span className="kit-srow-count kit-num">
        {count}
        <small>{of}</small>
      </span>
      {action && <span className="kit-srow-act">{action}</span>}
    </li>
  )
}

/** A class's streams on Seats, one StreamRow each. */
export function StreamRows({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <ol className={cn("kit-srows", className)} aria-label={label}>
      {children}
    </ol>
  )
}
