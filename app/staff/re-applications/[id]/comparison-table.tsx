"use client"

import { CellNote, EmptyValue, KeyValueList, Table, Tag, TagRow, TextLines } from "@/components/kit"

import "../re-applications.css"
import { ApplyFatherName } from "./apply-father"
import { ApplyField } from "./apply-field"
import { foldsAway, type ComparedField } from "./compare"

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
    <TextLines>
      {words}
      {(date || older) && (
        <TagRow>
          {date && <span className="kit-small kit-nowrap">{date}</span>}
          {older && <Tag tone="line">Older</Tag>}
        </TagRow>
      )}
    </TextLines>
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
  // The fold never says a field matches when it doesn't (`foldsAway`).
  const shown = rows.filter((row) => !foldsAway(row))
  const matched = rows.filter(foldsAway)
  const older = <Tag tone="line">Older</Tag>
  return (
    <Table
      label="Compared with the application"
      rows={shown}
      rowKey={(row) => row.field}
      stack
      // On a phone the headings that carry the dates are hidden, so the dates sit above the fields.
      stackIntro={
        <KeyValueList
          items={[
            {
              key: "On the application",
              value: (
                <>
                  {dates.lastChanged ? `Last changed ${dates.lastChanged}` : "Last change not known"} {dates.older === "application" && older}
                </>
              ),
            },
            {
              key: "Sent by the family",
              value: (
                <>
                  Arrived {dates.arrived} {dates.older === "form" && older}
                </>
              ),
            },
          ]}
        />
      }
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
              <TagRow className="ra-field">
                {row.label}
                {row.differed && <Tag tone="wait">Differs</Tag>}
              </TagRow>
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
              row.storedMissing ? <EmptyValue /> : <span className="ra-value kit-break">{row.stored}</span>,
          },
          {
            header: <DatedHeading words="Sent by the family" date={`Arrived ${dates.arrived}`} older={dates.older === "form"} />,
            name: "Sent by the family",
            stackLabel: "Sent",
            cell: (row) => (
              <span className={row.differed ? "ra-value kit-break kit-strong" : "ra-value kit-break"}>
                {row.sent}
                {row.typedAs && <CellNote>Typed as {row.typedAs}</CellNote>}
                {row.codeNote && <CellNote>{row.codeNote}</CellNote>}
                {row.sentNote && <CellNote>{row.sentNote}</CellNote>}
              </span>
            ),
          },
          ...(canApply
            ? [
                {
                  header: <span className="sr-only">Apply</span>,
                  cell: (row: ComparisonRow) => (
                    <>
                      {row.differed && row.matchesNow && <CellNote>Matches now</CellNote>}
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
