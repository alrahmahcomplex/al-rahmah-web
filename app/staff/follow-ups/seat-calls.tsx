import Link from "next/link"
import type { ReactNode } from "react"

import { Card, ListRow, Tag } from "@/components/kit"
import type { SeatCallQueue } from "@/lib/services/seat-calls"

import { leadTabHref } from "../applicants/[id]/tabs"
import { RecordCall, type CallTarget } from "./record-call"
import { LOST_CAPTION, lostCaption, lostChip, orangeCaption, orangeChip, parentText, rowStream } from "./seat-call-words"

// Follow-ups' Orange seats and Lost seats (#590, prototype Seat Map Build 2
// v3), above Overdue and Upcoming. The database decides who is on each list
// and in what order: Orange seats not called first, then those that can go,
// then the promised ones; Lost seats oldest first. Each row has "Record the
// call" for staff who may record follow-ups.
export function SeatCalls({ queue, today, canRecord }: { queue: SeatCallQueue; today: string; canRecord: boolean }) {
  return (
    <>
      {queue.orange.length > 0 && (
        <Card title={<Title text="Orange seats" count={queue.orange.length} />} titleId="follow-ups-orange" caption={orangeCaption(queue.orange)}>
          <ul aria-labelledby="follow-ups-orange" className="fu-list">
            {queue.orange.map((row) => {
              const chip = orangeChip(row)
              const target: CallTarget = {
                leadId: row.leadId,
                kind: "orange",
                studentName: row.studentName.toUpperCase(),
                admissionNumber: row.admissionNumber,
                stream: rowStream(row),
                parent: parentText(row.parent),
              }
              return (
                <SeatRow
                  key={row.leadId}
                  name={target.studentName}
                  number={row.admissionNumber}
                  caption={`${target.stream} · ${target.parent}`}
                  chip={<Tag tone={chip.tone}>{chip.text}</Tag>}
                  action={canRecord ? <RecordCall target={target} today={today} /> : null}
                />
              )
            })}
          </ul>
        </Card>
      )}
      {queue.lost.length > 0 && (
        <Card title={<Title text="Lost seats" count={queue.lost.length} />} titleId="follow-ups-lost" caption={LOST_CAPTION}>
          <ul aria-labelledby="follow-ups-lost" className="fu-list">
            {queue.lost.map((row) => {
              const chip = lostChip(row)
              const target: CallTarget = {
                leadId: row.leadId,
                kind: "lost",
                studentName: row.studentName.toUpperCase(),
                admissionNumber: row.admissionNumber,
                stream: rowStream(row),
                parent: parentText(row.parent),
                lost: { paid: row.paid, currentStudent: row.currentStudent, year: row.year },
              }
              return (
                <SeatRow
                  key={row.lostSeatId}
                  name={
                    <Link href={leadTabHref(row.leadId, "school-fee")} className="fu-seat-name">
                      {target.studentName}
                    </Link>
                  }
                  number={row.admissionNumber}
                  caption={lostCaption(row)}
                  chip={<Tag tone={chip.tone}>{chip.text}</Tag>}
                  action={canRecord ? <RecordCall target={target} today={today} /> : null}
                />
              )
            })}
          </ul>
        </Card>
      )}
    </>
  )
}

function Title({ text, count }: { text: string; count: number }) {
  return (
    <>
      {text} <span className="fu-number">{count}</span>
    </>
  )
}

function SeatRow({ name, number, caption, chip, action }: { name: ReactNode; number: string; caption: string; chip: ReactNode; action: ReactNode }) {
  return (
    <li className="fu-seat-row">
      <ListRow
        title={
          <span className="fu-title">
            {name}
            <span className="fu-number">{number}</span>
          </span>
        }
        caption={caption}
        trailing={
          <span className="fu-seat-end">
            {chip}
            {action}
          </span>
        }
      />
    </li>
  )
}
