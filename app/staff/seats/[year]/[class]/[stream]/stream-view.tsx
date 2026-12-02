"use client"

import Link from "next/link"
import { useState } from "react"

import { Button, ClassroomMap, PageActions, Popover, PopoverClose, Seat, Tag, TextLink, type SeatCounts, type SeatInfo, type TagTone } from "@/components/kit"
import { countSeats, deskLabel } from "@/lib/seat-map"

import { CallSheet, callToday, useCallRequest, type CallTarget } from "../../../../follow-ups/record-call"

import { paidLine } from "../../../seat-map-words"
import { ShareClassSheet } from "./share-sheet"

/** What a held desk's popover says. Name and lead only for staff who may view leads. */
export type DeskDetail = {
  admissionNumber: string
  studentName: string | null
  leadId: string | null
  currentStudent: boolean
  paid: number
  schoolFee: number | null
  /** An orange seat on Follow-ups (#590): its latest call, and the child the sheet names. */
  call?: { chip: { text: string; tone: TagTone }; target: CallTarget } | null
}


function DeskChip({ desk }: { desk: SeatInfo }) {
  if (desk.kind === "occupied") return <Tag tone="wait">Occupied</Tag>
  if (desk.kind === "booked") return <Tag tone="ok">Booked</Tag>
  return <Tag tone="taken">{desk.locked ? "Taken and locked" : "Taken"}</Tag>
}

function DeskPopover({
  desk,
  detail,
  year,
  mayManage,
  onCall,
}: {
  desk: SeatInfo
  detail: DeskDetail | undefined
  year: number
  mayManage: boolean
  /** Opens Record the call; null for staff who may not record calls. */
  onCall: ((target: CallTarget) => void) | null
}) {
  const trigger = <Seat kind={desk.kind} number={desk.number} locked={desk.locked} label={deskLabel(desk)} />
  if (desk.kind === "empty" || !detail) {
    return (
      <Popover size="narrow" closeLabel="Close" title="Empty seat" description="The next child who pays a deposit takes the first empty seat." trigger={trigger} />
    )
  }
  return (
    <Popover
      size="narrow"
      closeLabel="Close"
      title={detail.studentName?.toUpperCase() ?? detail.admissionNumber}
      description={`${detail.studentName ? `${detail.admissionNumber} · ` : ""}${detail.currentStudent ? "Current student" : "New student"}`}
      trigger={trigger}
    >
      <div className="sm-pop">
        <span className="sm-chips">
          <DeskChip desk={desk} />
          {detail.call && <Tag tone={detail.call.chip.tone}>{detail.call.chip.text}</Tag>}
        </span>
        <p>{paidLine(detail, year)}</p>
        {detail.leadId &&
          (detail.currentStudent ? (
            // A current student opens their own page (#581, v24); staff who may manage current students also get Remove and Move, which open it with that sheet.
            // An orange seat on Follow-ups offers Record the call first (#590).
            <span className="sm-pop-acts">
              {detail.call && onCall && (
                <PopoverClose render={<TextLink onClick={() => onCall(detail.call!.target)}>Record the call</TextLink>} />
              )}
              <Link href={`/staff/applicants/${detail.leadId}`} className="kit-link">
                Open the student
              </Link>
              {mayManage && (
                <>
                  <Link href={`/staff/applicants/${detail.leadId}?do=remove`} className="kit-link">
                    Remove from {year}
                  </Link>
                  <Link href={`/staff/applicants/${detail.leadId}?do=move`} className="kit-link">
                    Move to another class
                  </Link>
                </>
              )}
            </span>
          ) : (
            <Link href={`/staff/applicants/${detail.leadId}`} className="kit-link">
              Open the application
            </Link>
          ))}
      </div>
    </Popover>
  )
}

/** The classroom with its desks, and the share button and sheet of the stream page. */
export function StreamSeatsView({
  year,
  title,
  short,
  desks,
  details,
  counts,
  day,
  mayManage,
  mayCall = false,
}: {
  year: number
  /** The stream's name, such as "FORM 1 C (Boys)". */
  title: string
  /** Without who it takes, such as "FORM 1 C". */
  short: string
  desks: SeatInfo[]
  details: DeskDetail[]
  counts: SeatCounts
  /** Today in Tanzania, YYYY-MM-DD. */
  day: string
  /** May remove or move a current student (current_students.manage). */
  mayManage: boolean
  /** May record calls about seats (follow_ups.record). */
  mayCall?: boolean
}) {
  const [sharing, setSharing] = useState(false)
  // The parents' picture and message: the stream's seats only, never the children over them (#590).
  const inRoom = desks.slice(0, counts.seats)
  // Record the call, opened from an orange seat's popover; a fresh form each time.
  const [calling, setCalling] = useState<{ target: CallTarget; opening: number } | null>(null)
  const [callOpen, setCallOpen] = useState(false)
  const request = useCallRequest()
  const onCall = mayCall
    ? (target: CallTarget) => {
        request.forChild(target.leadId)
        setCalling((now) => ({ target, opening: (now?.opening ?? 0) + 1 }))
        setCallOpen(true)
      }
    : null
  return (
    <>
      <PageActions>
        <Button icon="chat" className="sm-share" onClick={() => setSharing(true)}>
          Share {short} through WhatsApp
        </Button>
      </PageActions>
      <ClassroomMap
        seats={counts.seats}
        over={desks.length - counts.seats}
        overLabel="Over the seats"
        front="Front of the class"
        seat={(i) => <DeskPopover desk={desks[i]} detail={details[i]} year={year} mayManage={mayManage} onCall={onCall} />}
      />
      {calling && (
        <CallSheet
          key={calling.opening}
          open={callOpen}
          onClose={() => setCallOpen(false)}
          onSaved={request.saved}
          requestId={request.requestId}
          target={calling.target}
          today={callToday(day)}
        />
      )}
      <ShareClassSheet open={sharing} onOpenChange={setSharing} year={year} title={title} short={short} desks={inRoom} counts={countSeats(inRoom)} day={day} />
    </>
  )
}
