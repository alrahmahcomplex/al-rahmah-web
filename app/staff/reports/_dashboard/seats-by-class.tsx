"use client"

import Link from "next/link"

import { Card, EmptyState, StatusLine, Table, TableFigure, Tag } from "@/components/kit"
import { formatCount } from "@/lib/format"
import type { ClassStreamFigures, SeatFiguresByClass, StreamSeatFigures } from "@/lib/services/dashboard"
import type { Result } from "@/lib/services/result"
import { cn } from "@/lib/utils"

import { TakesTag } from "../../seats/stream-sheets"
import { PanelHead } from "./panel"
import { SeatsYearFilter } from "./seats-year-filter"

// Seats by class: how full each class is in one Enrollment year, as it
// stands now. Counts only, never the leads holding the seats. Staff who may
// open Seats get a link to it, where the children waiting for a stream are
// named.
export function SeatsByClassPanel({
  seats,
  canOpenSeats,
  className,
}: {
  // Any refusal shows as could not be loaded; the dashboard leaves the panel
  // out for `forbidden`.
  seats: Result<SeatFiguresByClass, unknown>
  canOpenSeats: boolean
  // Where the panel sits in the dashboard's grid.
  className?: string
}) {
  const year = seats.ok ? seats.data.year : null
  return (
    <Card aria-labelledby="seats-heading" className={cn("rp-panel", className)}>
      <PanelHead
        headingId="seats-heading"
        title="Seats by class"
        periodTestId="seats-period"
        period={<>Now{year !== null && ` · Enrollment year ${year}`}</>}
        filter={seats.ok && year !== null ? <SeatsYearFilter year={year} years={seats.data.years} /> : undefined}
      />
      {!seats.ok ? (
        <StatusLine role={false}>These seats could not be loaded. Try again in a moment.</StatusLine>
      ) : year === null ? (
        <EmptyState title="No fee schedule yet" />
      ) : (
        <>
          <StreamSeatsTable classes={seats.data.classes} />
          <p className="rp-cap">
            A seat is filled by a current student, or by an applicant with a Seat priority. Over counts the children over a stream’s seats.
          </p>
          {canOpenSeats && (
            <Link href={`/staff/seats?year=${year}`} className="rp-link">
              Open the Seats screen
            </Link>
          )}
        </>
      )}
    </Card>
  )
}

// One row per stream under its class (#449, prototype v42), then the class
// total with how many wait for a stream. A class with no streams shows only
// its total: its seats are not set, and its children with a Seat priority
// count by priority (lead, 2026-11-19).
type StreamRow =
  | { kind: "class"; id: string; className: string }
  | { kind: "stream"; id: string; className: string; stream: StreamSeatFigures }
  | { kind: "total"; id: string; entry: ClassStreamFigures }

function streamRows(classes: readonly ClassStreamFigures[]): StreamRow[] {
  return classes.flatMap((entry): StreamRow[] => [
    ...(entry.streams.length > 0 ? [{ kind: "class" as const, id: `${entry.className} class`, className: entry.className }] : []),
    ...entry.streams.map((stream) => ({ kind: "stream" as const, id: stream.id, className: entry.className, stream })),
    { kind: "total" as const, id: `${entry.className} total`, entry },
  ])
}

const sum = (streams: readonly StreamSeatFigures[], pick: (s: StreamSeatFigures) => number) => streams.reduce((total, s) => total + pick(s), 0)

// A column’s figure for a stream, or for a class total: the streams added up,
// or, for a class with no streams, its seat holders.
function figure(row: StreamRow, pick: (s: StreamSeatFigures) => number, holders?: (e: ClassStreamFigures) => number) {
  if (row.kind === "class") return null
  if (row.kind === "stream") return formatCount(pick(row.stream))
  const { entry } = row
  if (entry.streams.length > 0) return <b>{formatCount(sum(entry.streams, pick))}</b>
  return holders ? <b>{formatCount(holders(entry))}</b> : null
}

/** A stream's figure, or its class's total, in red when `when` holds; "–" for none with `dash`. */
function Flagged({ row, pick, when, dash = false }: { row: StreamRow; pick: (s: StreamSeatFigures) => number; when: (n: number) => boolean; dash?: boolean }) {
  if (row.kind === "class") return null
  const n = row.kind === "stream" ? pick(row.stream) : sum(row.entry.streams, pick)
  const shown = dash && n === 0 ? "–" : formatCount(n)
  const figure = when(n) ? <TableFigure tone="bad">{shown}</TableFigure> : shown
  return row.kind === "total" ? <b>{figure}</b> : figure
}

function StreamSeatsTable({ classes }: { classes: ClassStreamFigures[] }) {
  return (
    <Table<StreamRow>
      label="Seats in each stream"
      rows={streamRows(classes)}
      rowKey={(row) => row.id}
      columns={[
        {
          header: "Stream",
          cell: (row) =>
            row.kind === "class" ? (
              <b>{row.className}</b>
            ) : row.kind === "stream" ? (
              (row.stream.label ? `${row.className} ${row.stream.label}` : row.className)
            ) : (
              <b>{row.entry.className} total</b>
            ),
        },
        {
          header: "Takes",
          cell: (row) =>
            row.kind === "stream" ? <TakesTag takes={row.stream.takes} /> : row.kind === "total" && row.entry.waiting > 0 ? <Tag tone="wait">{formatCount(row.entry.waiting)} waiting</Tag> : null,
        },
        {
          header: "Seats",
          align: "end",
          wrap: true,
          cell: (row) =>
            row.kind === "total" && row.entry.streams.length === 0 ? <span className="rp-quiet">Seats not set</span> : figure(row, (s) => s.seats),
        },
        { header: "Full", align: "end", wrap: true, cell: (row) => figure(row, (s) => s.full, (e) => e.full) },
        { header: "First instalment", align: "end", wrap: true, cell: (row) => figure(row, (s) => s.firstInstalment, (e) => e.firstInstalment) },
        { header: "Deposit", align: "end", wrap: true, cell: (row) => figure(row, (s) => s.deposit, (e) => e.deposit) },
        // Current students who have not paid (#581): their seats are filled, so
        // a stream's figures add up to its seats.
        { header: "Current students", align: "end", wrap: true, cell: (row) => figure(row, (s) => s.occupied, (e) => e.occupied) },
        {
          header: "Empty",
          align: "end",
          wrap: true,
          cell: (row) =>
            row.kind === "total" && row.entry.streams.length === 0 ? (
              <>
                <span className="rp-quiet" aria-hidden>
                  –
                </span>
                <span className="sr-only">Seats not set</span>
              </>
            ) : (
              <Flagged row={row} pick={(s) => s.free} when={(n) => n === 0} />
            ),
        },
        // Children over the seats (#590, "Class Over Places" v3): red when any, "–" when none.
        {
          header: "Over",
          align: "end",
          wrap: true,
          cell: (row) => (row.kind === "class" || (row.kind === "total" && row.entry.streams.length === 0) ? null : <Flagged row={row} pick={(s) => s.over} when={(n) => n > 0} dash />),
        },
      ]}
    />
  )
}
