import type { Metadata } from "next"

import { Card, Note, PageHeader, pageTitle, SeatTiles, StreamTable, Tag } from "@/components/kit"
import { createClient } from "@/utils/supabase/server"

import { parseScheduleYear } from "../../../../fees/years"
import StaffForbidden from "../../../../forbidden"
import StaffNotFound from "../../../../not-found"
import { requireStaff } from "../../../../session"
import { readClassSeats } from "../../../seat-map-data"
import { classFromSlug, shortStreamName, streamHref } from "../../../seat-map-routes"
import { plural, seatTiles, STREAM_TABLE_WORDS } from "../../../seat-map-words"
import { TakesTag } from "../../../stream-sheets"

import "../../../seats.css"

type Params = Promise<{ year: string; class: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const className = classFromSlug((await params).class)
  return { title: pageTitle(className ?? "Seats") }
}

// The class page (#581, prototype "Class Seat Map" v23): a class's streams,
// each stream's seats and how many of each kind. Opened from Home's Seats
// chart and from a class's title on Seats; for staff who may view payments.
export default async function ClassSeatsPage({ params }: { params: Params }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("payments.view")) return <StaffForbidden title="Seats" thing="seats" />
  const { year: yearText, class: slug } = await params
  const year = parseScheduleYear(yearText)
  const className = classFromSlug(slug)
  if (year === null || className === null) return <StaffNotFound />

  const read = await readClassSeats(await createClient(), year, className)
  if (!read.ok && read.error === "not_found") return <StaffNotFound />
  if (!read.ok && read.error === "forbidden") return <StaffForbidden title={className} thing="seats" />
  const trail = [{ label: "Seats", href: `/staff/seats?year=${year}` }]
  if (!read.ok) {
    return (
      <>
        <PageHeader title={className} trail={trail} />
        <Note tone="bad" role="alert">
          The seats could not be loaded. Try again in a moment.
        </Note>
      </>
    )
  }
  const { streams, counts } = read.data
  return (
    <>
      <PageHeader
        title={className}
        trail={trail}
        subtitle={
          <span className="sm-chips">
            <Tag>Year {year}</Tag>
            <Tag>{plural(streams.length, "stream", "streams")}</Tag>
            <Tag>{counts.seats} seats</Tag>
            {counts.empty > 0 ? <Tag>{counts.empty} empty</Tag> : <Tag tone="bad">Full</Tag>}
          </span>
        }
      />
      <div className="sm-stack">
        <SeatTiles label="Kinds of seat" tiles={seatTiles(counts, year)} />
        <Card title={`Streams in ${className}`} caption="Press a stream to see its seats, seat by seat.">
          <StreamTable
            label={`${className} streams`}
            words={STREAM_TABLE_WORDS}
            rows={streams.map(({ stream, counts: each }) => ({
              key: stream.id,
              name: shortStreamName(className, stream.label),
              href: streamHref(year, className, stream.id),
              counts: each,
              chips: (
                <>
                  <TakesTag takes={stream.takes} />
                  {each.empty === 0 && <Tag tone="bad">Full</Tag>}
                </>
              ),
            }))}
          />
        </Card>
      </div>
    </>
  )
}
