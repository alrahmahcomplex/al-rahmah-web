"use client"

import { KeyValueList, Table, Tag } from "@/components/kit"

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

// When each side was written, worded on the server so the page and the
// browser show the same: the compared details' last change on the lead (null
// when it could not be read) and the form's arrival. `older` names the
// earlier side; null when the last change is unread.
export type ComparisonDates = { lastChanged: string | null; arrived: string; older: "application" | "form" | null }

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
 * match fold away under one row (prototype XscvDpZzbCKhQWiPZ8W8oD v2), and on
 * a phone each field is a block, with the two dates above them.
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
  // Folded: the fields that match now and matched on arrival. One changed on
  // the lead since the form arrived stays in view, so the fold never says a
  // field matches when it doesn't.
  const shown = rows.filter((row) => row.differed || !row.matchesNow)
  const matched = rows.filter((row) => !row.differed && row.matchesNow)
  const older = <Tag tone="line">Older</Tag>
  return (
    <>
      {/* On a phone the headings that carry the dates are hidden, so the dates sit above the fields. */}
      <div className="ra-dates-phone">
        <KeyValueList
          items={[
            {
              key: "Application last changed",
              value: (
                <>
                  {dates.lastChanged ?? "Not known"} {dates.older === "application" && older}
                </>
              ),
            },
            {
              key: "Sent by the family",
              value: (
                <>
                  {dates.arrived} {dates.older === "form" && older}
                </>
              ),
            },
          ]}
        />
      </div>
      <Table
        label="Compared with the application"
        rows={shown}
        rowKey={(row) => row.field}
        stack
        more={{
          rows: matched,
          label: (open) =>
            open
              ? shown.length > 0
                ? "Hide the matching fields"
                : "Hide the fields"
              : shown.length > 0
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
                date={dates.lastChanged && `Last changed ${dates.lastChanged}`}
                older={dates.older === "application"}
              />
            ),
            name: "On the application",
            stackLabel: "Application",
            cell: (row) =>
              row.storedMissing ? <Tag tone="line">Not recorded yet</Tag> : <span className="ra-value">{row.stored}</span>,
          },
          {
            header: <DatedHeading words="Sent by the family" date={`Arrived ${dates.arrived}`} older={dates.older === "form"} />,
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
    </>
  )
}
