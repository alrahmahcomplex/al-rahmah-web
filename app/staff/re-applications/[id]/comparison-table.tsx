"use client"

import { Table, Tag } from "@/components/kit"

import { when } from "../format"
import "../re-applications.css"
import { ApplyFatherName } from "./apply-father"
import { ApplyField } from "./apply-field"
import type { ComparedField } from "./compare"

// One compared field as its row shows it, with what the server worked out:
// whether Apply is offered, and why a Discount code is not.
export type ComparisonRow = ComparedField & {
  applicable: boolean
  // Why a Discount code the family sent offers no Apply; null otherwise.
  codeNote: string | null
  // The children a contact change also reaches; empty for other fields.
  contactChildren: string[]
}

// The student, for Apply on the Father's full name row (#421).
export type FatherApply = { leadId: string; studentName: string; enrolled: boolean; pronoun: string | null }

// When each side was written: the compared details' last change on the lead
// (null when it could not be read) and the form's arrival.
export type ComparisonDates = { lastChanged: string | null; arrived: string }

// A column's heading with when that side was written, the earlier one tagged Older.
function DatedHeading({ words, date, older }: { words: string; date: string | null; older: boolean }) {
  return (
    <span className="ra-col-head">
      {words}
      {date && <span className="ra-when">{date}</span>}
      {older && <Tag tone="line">Older</Tag>}
    </span>
  )
}

/**
 * What the lead holds now beside what the family sent, field by field. A
 * field that differed on arrival is tagged Differs and its sent value is
 * bold; on an open lead staff with leads.edit Apply each one. The fields that
 * matched on arrival fold away under one row (prototype XscvDpZzbCKhQWiPZ8W8oD
 * v2), and on a phone each field is a block.
 */
export function ComparisonTable({
  reApplicationId,
  dates,
  rows,
  canApply,
  father,
}: {
  reApplicationId: string
  dates: ComparisonDates
  rows: ComparisonRow[]
  canApply: boolean
  father: FatherApply
}) {
  const differed = rows.filter((row) => row.differed)
  const matched = rows.filter((row) => !row.differed)
  // The earlier of the two is tagged; nothing is when the last change is unread.
  const applicationOlder = dates.lastChanged !== null && Date.parse(dates.lastChanged) < Date.parse(dates.arrived)
  const formOlder = dates.lastChanged !== null && !applicationOlder
  return (
    <Table
      label="Compared with the application"
      rows={differed}
      rowKey={(row) => row.field}
      stack
      more={{
        rows: matched,
        label: (open) =>
          open
            ? differed.length > 0
              ? "Hide the matching fields"
              : "Hide the fields"
            : differed.length > 0
              ? `${matched.length} more ${matched.length === 1 ? "field matches" : "fields match"}`
              : `Show the ${matched.length} fields`,
      }}
      columns={[
        {
          header: "Field",
          rowHeader: true,
          cell: (row) => (
            <span className="ra-field">
              {row.label}
              {row.differed && <Tag tone="wait">Differs</Tag>}
            </span>
          ),
        },
        {
          header: (
            <DatedHeading
              words="On the application"
              date={dates.lastChanged && `Last changed ${when(dates.lastChanged)}`}
              older={applicationOlder}
            />
          ),
          name: "On the application",
          stackLabel: "Application",
          cell: (row) =>
            row.storedMissing ? <Tag tone="line">Not recorded yet</Tag> : <span className="ra-value">{row.stored}</span>,
        },
        {
          header: <DatedHeading words="Sent by the family" date={`Arrived ${when(dates.arrived)}`} older={formOlder} />,
          name: "Sent by the family",
          stackLabel: "Sent",
          cell: (row) => (
            <span className="ra-value" data-differed={row.differed ? "" : undefined}>
              {row.sent}
              {row.typedAs && <small className="ra-sub">Typed as {row.typedAs}</small>}
              {row.codeNote && <small className="ra-sub">{row.codeNote}</small>}
              {row.sentNote && <small className="ra-sub">{row.sentNote}</small>}
            </span>
          ),
        },
        ...(canApply
          ? [
              {
                header: <span className="sr-only">Apply</span>,
                cell: (row: ComparisonRow) => (
                  <>
                    {row.differed && row.matchesNow && <small className="ra-sub">Matches now</small>}
                    {row.field === "father_full_name" ? (
                      // Kept once applied, so a sheet that follows the save stays open.
                      row.differed &&
                      row.sentNote === null && (
                        <ApplyFatherName
                          reApplicationId={reApplicationId}
                          leadId={father.leadId}
                          studentName={father.studentName}
                          sent={row.sent}
                          enrolled={father.enrolled}
                          pronoun={father.pronoun}
                          offered={row.applicable}
                        />
                      )
                    ) : (
                      row.applicable && (
                        <ApplyField reApplicationId={reApplicationId} field={row.field} label={row.label} contactChildren={row.contactChildren} />
                      )
                    )}
                  </>
                ),
              },
            ]
          : []),
      ]}
    />
  )
}
