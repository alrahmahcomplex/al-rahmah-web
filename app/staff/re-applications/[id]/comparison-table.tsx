"use client"

import { Table, Tag } from "@/components/kit"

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

/**
 * What the lead holds now beside what the family sent, field by field. A
 * field that differed on arrival is tagged Differs and its sent value is
 * bold; on an open lead staff with leads.edit Apply each one.
 */
export function ComparisonTable({
  reApplicationId,
  rows,
  canApply,
  father,
}: {
  reApplicationId: string
  rows: ComparisonRow[]
  canApply: boolean
  father: FatherApply
}) {
  return (
    <Table
      label="Compared with the application"
      rows={rows}
      rowKey={(row) => row.field}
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
          header: "On the application",
          cell: (row) =>
            row.storedMissing ? <Tag tone="line">Not recorded yet</Tag> : <span className="ra-value">{row.stored}</span>,
        },
        {
          header: "Sent by the family",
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
