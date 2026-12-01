"use client"

import { Fragment, type CSSProperties, type ReactNode } from "react"

import { cn } from "@/lib/utils"

import { DoorShapes } from "./classroom-door"
import { SeatDrawing, useSvgId } from "./seat"
import { seatCount, seatLayout } from "./seat-layout"
import "./seat-map.css"

export type ClassroomMapProps = {
  /** How many seats the stream has. */
  seats: number
  /** Draws the desk at a place, 0 at the front left, row by row, in desk order. */
  seat: (index: number) => ReactNode
  /** The plain words under the whiteboard, such as "Front of the class". */
  front: string
  /**
   * Children over the seats (#590): their desks stand in an extra row at the
   * back, under `overLabel`, aligned with the room's columns. `seat` draws
   * them as the places after the seats: `seats` to `seats + over - 1`.
   */
  over?: number
  /** The red caption over the extra row, such as "Over the seats". */
  overLabel?: string
  className?: string
}

/**
 * The Classroom map (#581, prototype "Class Seat Map" v23): a room with
 * thin walls, a door at the top left, two windows on each side and a
 * whiteboard in the middle of the front wall. Five rows of desks in groups
 * with a walkway between them (`seatLayout`). The floor is faint lavender;
 * nothing else is drawn. The same on a phone, smaller: the room reads its
 * own width.
 */
export function ClassroomMap({ seats: given, seat, front, over: givenOver = 0, overLabel, className }: ClassroomMapProps) {
  const seats = seatCount(given)
  const over = seatCount(givenOver)
  // A stream with no seats still lays its over desks out as five rows would.
  const layout = seatLayout(seats || over)
  const doorId = useSvgId()
  const rows: ReactNode[] = []
  const overRows = over > 0 ? Math.ceil(over / layout.cols) : 0
  for (let r = 0; r < (seats > 0 ? layout.rows : 0) + overRows; r++) {
    const back = seats > 0 ? r - layout.rows : r
    // The first place of this row: the seats row by row, then the over desks.
    const start = back < 0 ? r * layout.cols : seats + back * layout.cols
    const end = back < 0 ? seats : seats + over
    let c = 0
    if (back === 0 && overLabel) rows.push(<p key="over" className="kit-room-over">{overLabel}</p>)
    rows.push(
      <div key={r} className="kit-room-row" data-over={back >= 0 || undefined}>
        {layout.groups.map((size, g) => {
          const cells: ReactNode[] = []
          for (let j = 0; j < size; j++, c++) {
            const index = start + c
            cells.push(
              index < end ? (
                <Fragment key={index}>{seat(index)}</Fragment>
              ) : (
                <span key={index} className="kit-seat" data-gap aria-hidden="true">
                  <SeatDrawing kind="empty" />
                </span>
              ),
            )
          }
          return (
            <div key={g} className="kit-room-group">
              {cells}
            </div>
          )
        })}
      </div>,
    )
  }
  return (
    <div className={cn("kit-room", className)} style={{ "--kit-room-cols": layout.cols, "--kit-room-aisles": layout.groups.length - 1 } as CSSProperties}>
      <div className="kit-room-walls">
        <span className="kit-room-door" aria-hidden="true">
          <svg viewBox="-18 -44 112 76">
            <DoorShapes id={doorId} />
          </svg>
        </span>
        <span className="kit-room-window" data-side="left" data-at="a" aria-hidden="true" />
        <span className="kit-room-window" data-side="left" data-at="b" aria-hidden="true" />
        <span className="kit-room-window" data-side="right" data-at="a" aria-hidden="true" />
        <span className="kit-room-window" data-side="right" data-at="b" aria-hidden="true" />
        <div className="kit-room-board" aria-hidden="true" />
        <p className="kit-room-front">{front}</p>
        <div className="kit-room-desks">{rows}</div>
      </div>
    </div>
  )
}
