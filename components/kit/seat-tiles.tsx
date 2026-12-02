"use client"

import { cn } from "@/lib/utils"

import { SeatDrawing, type SeatKind } from "./seat"
import "./seat-map.css"

export type SeatTile = {
  kind: SeatKind
  locked?: boolean
  /** The kind's name, such as "Taken and locked". */
  name: string
  /** One short line on what the kind means. */
  caption: string
  count: number
}

/**
 * Seat tiles (#581, prototype "Class Seat Map" v23): the kinds of seat with
 * their counts, for one stream or a whole class. Five across; two across in
 * a narrow space, the last one full width.
 */
export function SeatTiles({ label, tiles, className }: { label: string; tiles: readonly SeatTile[]; className?: string }) {
  return (
    <div className={cn("kit-tiles-wrap", className)}>
      <ul className="kit-tiles" aria-label={label}>
        {tiles.map((tile) => (
          <li key={`${tile.kind}${tile.locked ? "-locked" : ""}`} className="kit-tile">
            <SeatDrawing kind={tile.kind} locked={tile.locked} />
            <span className="kit-tile-n">{tile.count}</span>
            <b className="kit-tile-name">{tile.name}</b>
            <small className="kit-tile-cap">{tile.caption}</small>
          </li>
        ))}
      </ul>
    </div>
  )
}
