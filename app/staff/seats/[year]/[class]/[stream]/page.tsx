import type { Metadata } from "next"

import { Card, Note, PageHeader, pageTitle, SeatTiles, Tag } from "@/components/kit"
import { tanzaniaToday } from "@/lib/school-calendar"
import { getSeatCallQueue, type OrangeSeatRow } from "@/lib/services/seat-calls"
import { streamName } from "@/lib/services/streams"
import { createClient } from "@/utils/supabase/server"

import { parseScheduleYear } from "../../../../fees/years"
import { orangeChip, parentText, rowStream } from "../../../../follow-ups/seat-call-words"
import StaffForbidden from "../../../../forbidden"
import StaffNotFound from "../../../../not-found"
import { requireStaff } from "../../../../session"
import { readStreamSeats } from "../../../seat-map-data"
import { classFromSlug, classHref, shortStreamName } from "../../../seat-map-routes"
import { seatTiles } from "../../../seat-map-words"
import { TakesTag } from "../../../stream-sheets"
import { StreamSeatsView, type DeskDetail } from "./stream-view"

import "../../../seats.css"

type Params = Promise<{ year: string; class: string; stream: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const className = classFromSlug((await params).class)
  return { title: pageTitle(className ? `${className} seats` : "Seats") }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The stream page (#581, prototype "Class Seat Map" v23): the classroom with
// one desk a seat, and the share sheet for the Class picture. For staff who
// may view payments; names and the link to the application only for staff
// who may also view leads.
export default async function StreamSeatsPage({ params }: { params: Params }) {
  const staff = await requireStaff()
  if (!staff.permissions.includes("payments.view")) return <StaffForbidden />
  const { year: yearText, class: slug, stream: streamId } = await params
  const year = parseScheduleYear(yearText)
  const className = classFromSlug(slug)
  if (year === null || className === null || !UUID.test(streamId)) return <StaffNotFound />

  const supabase = await createClient()
  const mayViewLeads = staff.permissions.includes("leads.view")
  const read = await readStreamSeats(supabase, year, className, streamId)
  if (!read.ok && read.error === "not_found") return <StaffNotFound />
  if (!read.ok && read.error === "forbidden") return <StaffForbidden />
  const trail = [
    { label: "Seats", href: `/staff/seats?year=${year}` },
    { label: className, href: classHref(year, className) },
  ]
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
  const { stream, held, desks, counts } = read.data
  const title = streamName(className, stream.label, stream.takes)
  // The orange seats on Follow-ups (#590), for staff who may view leads. Only a
  // full stream with an unpaid current student can have one there (an empty
  // seat in the stream keeps its side off the list), so the school-wide
  // list is read only then. Until C1d gives stream_seats the call state.
  // Without the list the popovers leave the call out.
  const calls = mayViewLeads && counts.empty === 0 && counts.occupied > 0 ? await getSeatCallQueue(supabase) : null
  const orange = new Map<string, OrangeSeatRow>(
    calls?.ok ? calls.data.orange.filter((row) => row.stream.id === streamId).map((row) => [row.leadId, row]) : [],
  )
  // What a desk's popover says, by desk; names only for staff who may view leads (the read leaves them out otherwise).
  const details: DeskDetail[] = held
    .toSorted((a, b) => a.seat - b.seat)
    .map((seat) => ({
      admissionNumber: seat.admissionNumber,
      studentName: mayViewLeads ? seat.studentName : null,
      leadId: mayViewLeads ? seat.leadId : null,
      currentStudent: seat.currentStudent,
      paid: seat.paid,
      schoolFee: seat.schoolFee,
      call: callOf(orange.get(seat.leadId)),
    }))
  return (
    <>
      <PageHeader
        title={title}
        trail={trail}
        subtitle={
          <span className="sm-chips">
            <TakesTag takes={stream.takes} />
            <Tag>Year {year}</Tag>
            <Tag>{counts.seats} seats</Tag>
            {counts.empty > 0 ? <Tag>{counts.empty} empty</Tag> : <Tag tone="bad">Full</Tag>}
          </span>
        }
      />
      <div className="sm-stack">
        <SeatTiles label="Kinds of seat" tiles={seatTiles(counts, year)} />
        <Card className="sm-room-card">
          <StreamSeatsView
            year={year}
            title={title}
            short={shortStreamName(className, stream.label)}
            desks={desks}
            details={details}
            counts={counts}
            day={tanzaniaToday()}
            mayManage={mayViewLeads && staff.permissions.includes("current_students.manage")}
            mayCall={mayViewLeads && staff.permissions.includes("follow_ups.record")}
          />
        </Card>
      </div>
    </>
  )
}

// An orange seat's latest call and the child Record the call names.
function callOf(row: OrangeSeatRow | undefined): DeskDetail["call"] {
  if (!row) return null
  return {
    chip: orangeChip(row),
    target: {
      leadId: row.leadId,
      kind: "orange",
      studentName: row.studentName.toUpperCase(),
      admissionNumber: row.admissionNumber,
      stream: rowStream(row),
      parent: parentText(row.parent),
    },
  }
}
