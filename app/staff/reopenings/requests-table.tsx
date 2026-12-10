"use client"

import Link from "next/link"

import { NameCell, StatusChip, Table, TagRow } from "@/components/kit"
import type { LeadClosure, LeadStatus } from "@/lib/services/leads"

import "./reopenings.css"

export type RequestRow = {
  id: string
  leadId: string
  admissionNumber: string
  studentName: string
  status: LeadStatus
  closure: LeadClosure | null
  requestedBy: string
  requestedAt: string
  requestedOn: string
  source: string
  reason: string
}

/** The Pending requests, as the prototype's Reopening requests table shows them. The Admission Number opens the application. */
export function RequestsTable({ rows }: { rows: RequestRow[] }) {
  return (
    <Table
      label="Pending reopening requests"
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          header: "Student",
          cell: (row) => (
            <NameCell
              name={row.studentName}
              caption={
                <Link href={`/staff/applicants/${row.leadId}`}>
                  {row.admissionNumber}
                </Link>
              }
            />
          ),
        },
        {
          header: "Asked by",
          cell: (row) => (
            <NameCell
              name={row.requestedBy}
              caption={
                <>
                  <time dateTime={row.requestedAt}>{row.requestedOn}</time> · {row.source}
                </>
              }
            />
          ),
        },
        { header: "Why the family is back", cell: (row) => <span className="kit-pre kit-measure rq-reason">{row.reason}</span> },
        {
          header: "Status",
          cell: (row) => (
            <TagRow>
              <StatusChip status={row.status} />
              {row.closure && <StatusChip status={row.closure} />}
            </TagRow>
          ),
        },
      ]}
    />
  )
}
