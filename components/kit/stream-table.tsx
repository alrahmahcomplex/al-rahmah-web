"use client"

import Link from "next/link"
import type { ReactNode } from "react"

import { Icon } from "@/components/icons"
import { cn } from "@/lib/utils"

import type { SeatKind } from "./seat"
import "./seat-map.css"

/** How many seats of each kind; `taken` leaves out the locked ones, which `locked` counts. */
export type SeatCounts = { seats: number; empty: number; occupied: number; booked: number; taken: number; locked: number }

type Column = keyof SeatCounts

const COLUMNS: readonly { key: Column; kind?: SeatKind }[] = [
  { key: "seats" },
  { key: "empty", kind: "empty" },
  { key: "occupied", kind: "occupied" },
  { key: "booked", kind: "booked" },
  { key: "taken", kind: "taken" },
  { key: "locked", kind: "taken" },
]

/** The headings, such as "Empty", and the short words after a number on a phone, such as "empty". */
export type StreamTableWords = {
  stream: string
  headings: Record<Column, string>
  units: Record<Column, string>
}

export type StreamTableRow = {
  key: string
  /** The stream's name, such as "FORM 1 C". */
  name: string
  href: string
  /** Chips after the name: who the stream takes, Full. */
  chips?: ReactNode
  counts: SeatCounts
}

/** A bar in the seat colours: Taken (locked included), Booked, Occupied, then Empty. */
export function SeatBar({ counts }: { counts: SeatCounts }) {
  const parts: [SeatKind, number][] = [
    ["taken", counts.taken + counts.locked],
    ["booked", counts.booked],
    ["occupied", counts.occupied],
    ["empty", counts.empty],
  ]
  return (
    <span className="kit-seat-bar" aria-hidden="true">
      {parts.map(([kind, n]) => (n > 0 ? <i key={kind} data-kind={kind} style={{ flex: n }} /> : null))}
    </span>
  )
}

/**
 * The Stream table (#581, prototype "Class Seat Map" v23): the class page's
 * rows. A stream, its bar in the seat colours, its seats and how many of
 * each kind. The stream's name is a link that covers the whole row. In a
 * narrow space the numbers go under the bar, each with its word.
 */
export function StreamTable({ label, words, rows, className }: { label: string; words: StreamTableWords; rows: readonly StreamTableRow[]; className?: string }) {
  return (
    <div className={cn("kit-streams", className)}>
      <div className="kit-streams-head" aria-hidden="true">
        <span />
        <span>{words.stream}</span>
        <span />
        {COLUMNS.map((c) => (
          <span key={c.key} className="kit-streams-h">
            {c.kind && <i className="kit-seat-sw" data-kind={c.kind} />}
            {words.headings[c.key]}
          </span>
        ))}
        <span />
      </div>
      <ol className="kit-streams-list" aria-label={label}>
        {rows.map((row, i) => (
          <li key={row.key} className="kit-streams-row">
            <span className="kit-streams-pos" aria-hidden="true">
              {i + 1}
            </span>
            <span className="kit-streams-name">
              <Link href={row.href} className="kit-streams-link">
                {row.name}
              </Link>
              {row.chips}
            </span>
            <SeatBar counts={row.counts} />
            <span className="kit-streams-nums">
              {COLUMNS.map((c) => (
                <span key={c.key} className="kit-streams-n" data-zero={row.counts[c.key] === 0 || undefined}>
                  {row.counts[c.key]}
                  <small> {words.units[c.key]}</small>
                </span>
              ))}
            </span>
            <Icon name="right" />
          </li>
        ))}
      </ol>
    </div>
  )
}
