"use client"

import { useState } from "react"

import { Button, Card, SelectionBar, Table, Tag } from "@/components/kit"

// Ticking rows and the bar over them (family SMS prototype
// KA76QVeYBjdbNQn6RD63t9, screen 5), with the prototype's example rows.
// Fixture names only.

type PickRow = { sn: number; name: string; result: string; fee: "Paid" | "Not Paid"; ready: boolean }

const ROWS: PickRow[] = [
  { sn: 1442, name: "NEEMA JUMA KASSIM", result: "Passed", fee: "Paid", ready: true },
  { sn: 1441, name: "ZUHURA SALIM MRISHO", result: "Conditional", fee: "Paid", ready: true },
  { sn: 1440, name: "OMARI RASHID HAMISI", result: "Failed", fee: "Paid", ready: true },
  { sn: 1438, name: "YUSUF BAKARI MOHAMED", result: "Passed", fee: "Not Paid", ready: false },
]

export function TablePickCard() {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(["1442", "1441"]))
  return (
    <Card stack id="table-pick" title="Ticking rows" data-bento="full">
      <p className="kit-spec">
        A box before each row that can be ticked; the heading&apos;s box ticks every such row on show, or clears them, and shows a dash
        when only some are. A ticked row is on Lavender Whisper. The bar over the table says what is ticked, with the action and Clear.
      </p>
      {picked.size > 0 && (
        <SelectionBar
          actions={
            <>
              <Button size="small" icon="smscode">
                Send {picked.size} {picked.size === 1 ? "result" : "results"} by SMS
              </Button>
              <Button variant="ghost" size="small" onClick={() => setPicked(new Set())}>
                Clear
              </Button>
            </>
          }
        >
          <b>{picked.size} selected</b> · about {picked.size * 2} SMS
        </SelectionBar>
      )}
      <Table<PickRow>
        label="Results"
        rows={ROWS}
        rowKey={(row) => String(row.sn)}
        pick={{
          picked,
          onChange: setPicked,
          can: (row) => row.ready,
          label: (row) => `Select ${row.name}`,
          allLabel: "Select every result ready to send",
        }}
        columns={[
          { header: "S/N", cell: (row) => row.sn },
          { header: "Student", rowHeader: true, cell: (row) => row.name },
          { header: "Result", cell: (row) => row.result },
          { header: "Fee", cell: (row) => <Tag tone={row.fee === "Paid" ? "ok" : "wait"}>{row.fee}</Tag> },
        ]}
      />
      <SelectionBar progress={{ done: 2, total: 6 }}>
        <b>Sending 2 of 6…</b> Keep this page open until it finishes.
      </SelectionBar>
    </Card>
  )
}
