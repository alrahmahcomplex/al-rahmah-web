"use client"

import { Table } from "@/components/kit"
import { formatCount } from "@/lib/format"
import type { LeadsByClass } from "@/lib/services/dashboard"

// The Leads by enrollment class table: every class in school order, zeros
// included, and the panel total.
export function LeadsByClassTable({ counts }: { counts: LeadsByClass }) {
  return (
    <>
      <Table
        label="Applicants in each class"
        rows={counts.classes}
        rowKey={(row) => row.className}
        columns={[
          { header: "Class", cell: (row) => row.className },
          {
            header: "Applicants",
            align: "end",
            wrap: true,
            cell: (row) => (
              <span className={row.count === 0 ? "kit-meta" : undefined} data-testid={`classes-count-${row.className}`}>
                {formatCount(row.count)}
              </span>
            ),
          },
        ]}
        total={["Total", <span key="total" data-testid="classes-total">{formatCount(counts.total)}</span>]}
      />
      <p className="kit-small">Counted by the date the application was created</p>
    </>
  )
}
