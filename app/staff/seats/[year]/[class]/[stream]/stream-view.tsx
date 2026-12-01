"use client"

import Link from "next/link"
import { useState } from "react"

import { Button, ClassroomMap, PageActions, Popover, Seat, Tag, type SeatCounts, type SeatInfo } from "@/components/kit"
import { deskLabel } from "@/lib/seat-map"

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
}


function DeskChip({ desk }: { desk: SeatInfo }) {
  if (desk.kind === "occupied") return <Tag tone="wait">Occupied</Tag>
  if (desk.kind === "booked") return <Tag tone="ok">Booked</Tag>
  return <Tag tone="taken">{desk.locked ? "Taken and locked" : "Taken"}</Tag>
}

function DeskPopover({ desk, detail, year, mayManage }: { desk: SeatInfo; detail: DeskDetail | undefined; year: number; mayManage: boolean }) {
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
        <span>
          <DeskChip desk={desk} />
        </span>
        <p>{paidLine(detail, year)}</p>
        {detail.leadId &&
          (detail.currentStudent ? (
            // A current student opens their own page (#581, v24); staff who may manage current students also get Remove and Move, which open it with that sheet.
            <span className="sm-pop-acts">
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
}) {
  const [sharing, setSharing] = useState(false)
  return (
    <>
      <PageActions>
        <Button icon="chat" className="sm-share" onClick={() => setSharing(true)}>
          Share {short} through WhatsApp
        </Button>
      </PageActions>
      <ClassroomMap seats={desks.length} front="Front of the class" seat={(i) => <DeskPopover desk={desks[i]} detail={details[i]} year={year} mayManage={mayManage} />} />
      <ShareClassSheet open={sharing} onOpenChange={setSharing} year={year} title={title} short={short} desks={desks} counts={counts} day={day} />
    </>
  )
}
